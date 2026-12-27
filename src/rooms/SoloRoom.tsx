import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertGate, ROOM_SOUNDS, pickDetection, type RoomSoundId } from '../shared/roomEngine';
import { MAX_REPLY_LENGTH, QUICK_REPLIES, type HeardSpeech } from '../shared/conversation';
import type { PhoneListener, SoundWindow } from '../lib/listener';
import { blobToBase64 } from '../lib/audio';
import { holdScreenAwake } from '../lib/listener-screen';
import { loadPlan, type SafetyPlan } from '../shared/safety';
import { FireAlert } from './FireAlert';
import { SafetySetup } from './SafetySetup';
import { Button, Card, Shell } from './ui';

const CLIP_MS = 6000;
type Line = { who: 'visitor'; heard: HeardSpeech } | { who: 'guest'; text: string };

/** The whole product on the guest's own phone: hear, show, read the visitor, reply aloud. */
export function SoloRoom({ onLeave }: { onLeave: () => void }) {
  const [phase, setPhase] = useState<'off' | 'loading' | 'on'>('off');
  const [stalled, setStalled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<RoomSoundId | null>(null);
  const [plan, setPlan] = useState<SafetyPlan>(loadPlan);
  const [planning, setPlanning] = useState(false);
  const [practice, setPractice] = useState(false);
  const [talking, setTalking] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [hearingState, setHearingState] = useState<'idle' | 'recording' | 'reading'>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [label, setLabel] = useState('');
  const listener = useRef<PhoneListener | null>(null);
  const gate = useRef(new AlertGate());
  const last = useRef(0);
  const speakingUntil = useRef(0);
  const talkingRef = useRef(false);
  const hearingRef = useRef<'idle' | 'recording' | 'reading'>('idle');
  talkingRef.current = talking;
  hearingRef.current = hearingState;

  const stop = useCallback(() => {
    listener.current?.stop();
    listener.current = null;
    setPhase('off');
  }, []);
  useEffect(() => () => listener.current?.stop(), []);

  const onWindow = useCallback((w: SoundWindow) => {
    const now = Date.now();
    last.current = now;
    const top = w.scores.reduce((a, b) => (b.score > a.score ? b : a), { label: '', score: 0 });
    setLabel(top.score >= 0.2 ? top.label : '');
    // The phone must not react to its own voice.
    if (now < speakingUntil.current) return;
    const hit = pickDetection(w.scores);
    // Mid-conversation only a fire alarm may take over the screen.
    if (talkingRef.current && hit?.sound !== 'fire') return;
    if (gate.current.push(hit, now) && hit) {
      if (hit.sound === 'fire') setPractice(false);
      setAlert((cur) => (cur === 'fire' ? cur : hit.sound));
    }
  }, []);

  const start = async () => {
    setError(null);
    setPhase('loading');
    // Phones allow speech only after a tap, so unlock it now, before any alarm.
    if (plan.mode === 'hear' && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('SoundHalo is starting.'));
    try {
      const { PhoneListener: Listener } = await import('../lib/listener');
      const l = new Listener();
      listener.current = l;
      await l.start(onWindow, () => {
        stop();
        setError('The microphone was disconnected. Start again.');
      });
      last.current = Date.now();
      setPhase('on');
      navigator.vibrate?.(200);
    } catch (e) {
      stop();
      setError(
        e instanceof Error && e.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow it in the browser settings, then try again.'
          : e instanceof Error ? e.message : 'Listening could not start.'
      );
    }
  };

  useEffect(() => {
    if (phase !== 'on') return;
    const release = holdScreenAwake();
    const t = window.setInterval(() => setStalled(Date.now() - last.current > 3000), 1000);
    return () => {
      release();
      window.clearInterval(t);
      setStalled(false);
    };
  }, [phase]);

  useEffect(() => {
    if (!alert) return;
    const buzz = () => navigator.vibrate?.(ROOM_SOUNDS[alert].vibrate);
    buzz();
    const t = window.setInterval(buzz, 3500);
    return () => {
      window.clearInterval(t);
      navigator.vibrate?.(0);
    };
  }, [alert]);

  const hear = async () => {
    const l = listener.current;
    if (!l || hearingRef.current !== 'idle') return;
    setNote(null);
    hearingRef.current = 'recording';
    setHearingState('recording');
    try {
      const clip = await l.record(CLIP_MS);
      hearingRef.current = 'reading';
      setHearingState('reading');
      const res = await fetch('/api/conversation/hear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: await blobToBase64(clip), mimeType: clip.type }),
      });
      const body = (await res.json()) as HeardSpeech & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'The words could not be read.');
      if (body.clear) setLines((p) => [...p, { who: 'visitor', heard: body }]);
      else setNote('No clear words were heard. Ask the person to speak close to the phone.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The words could not be read.');
    } finally {
      hearingRef.current = 'idle';
      setHearingState('idle');
    }
  };

  const say = (words: string) => {
    const t = words.trim();
    if (!t) return;
    setLines((p) => [...p, { who: 'guest', text: t }]);
    setDraft('');
    if (!('speechSynthesis' in window)) {
      setNote('This phone cannot speak. Show the screen to the person instead.');
      return;
    }
    const u = new SpeechSynthesisUtterance(t);
    u.lang = 'en-IN';
    u.rate = 0.95;
    speakingUntil.current = Date.now() + 1500 + t.length * 90;
    u.onend = () => { speakingUntil.current = Date.now() + 800; };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  if (alert === 'fire') {
    return (
      <FireAlert
        key={practice ? 'practice' : 'real'}
        plan={plan}
        practice={practice}
        onSpeak={(ms) => { speakingUntil.current = Math.max(speakingUntil.current, Date.now() + (practice ? 0 : ms)); }}
        onSafe={() => { setAlert(null); setPractice(false); }}
      />
    );
  }

  if (alert) {
    const s = ROOM_SOUNDS[alert];
    return (
      <div
        role="alertdialog"
        aria-labelledby="alert-title"
        aria-describedby="alert-action"
        className="on-signal room-flash flex min-h-screen flex-col justify-between p-7 text-white"
        style={{ '--flash': s.color } as React.CSSProperties}
      >
        <p className="text-lg font-semibold">SoundHalo</p>
        <div className="space-y-5">
          <h1 id="alert-title" className="font-display text-6xl font-extrabold leading-none break-words">{s.title}</h1>
          <p id="alert-action" className="text-2xl font-medium">
            A knock or doorbell was heard.
          </p>
        </div>
        <div className="space-y-3">
          {alert === 'door' && (
            <button
              type="button"
              autoFocus
              disabled={hearingState !== 'idle'}
              onClick={() => { setAlert(null); setTalking(true); void hear(); }}
              className="min-h-18 w-full cursor-pointer rounded-full bg-white px-6 text-2xl font-bold text-slate-950 disabled:opacity-50"
            >
              See what they say
            </button>
          )}
          <button
            type="button"
            autoFocus={alert !== 'door'}
            onClick={() => setAlert(null)}
            className={`min-h-18 w-full cursor-pointer rounded-full px-6 text-2xl font-bold ${
              alert === 'door' ? 'border-2 border-white text-white' : 'bg-white text-slate-950'
            }`}
          >
            I saw this
          </button>
        </div>
      </div>
    );
  }

  if (planning) {
    return (
      <Shell>
        <SafetySetup plan={plan} onSaved={(p) => { setPlan(p); setPlanning(false); }} />
        <Button tone="quiet" onClick={() => setPlanning(false)}>Cancel</Button>
      </Shell>
    );
  }

  if (talking) {
    const lastHeard = [...lines].reverse().find((l) => l.who === 'visitor');
    const replies = lastHeard?.who === 'visitor' && lastHeard.heard.replies.length ? lastHeard.heard.replies : QUICK_REPLIES;
    return (
      <Shell>
        <h1 className="font-display text-4xl font-bold">At the door</h1>
        <div aria-live="polite" className="space-y-4">
          {lines.map((l, i) =>
            l.who === 'visitor' ? (
              <div key={i} className="rounded-xl border border-line bg-card p-5">
                <p className="text-sm text-slate-600 dark:text-slate-300">They said, in {l.heard.language}</p>
                <p className="mt-1 text-3xl font-bold leading-tight">{l.heard.english || l.heard.original}</p>
                {l.heard.original && l.heard.original !== l.heard.english && <p className="mt-2 text-lg">{l.heard.original}</p>}
              </div>
            ) : (
              <div key={i} className="ml-10 rounded-xl bg-brand-500 p-5 text-white">
                <p className="text-sm">You said</p>
                <p className="mt-1 text-xl font-semibold">{l.text}</p>
              </div>
            )
          )}
        </div>
        {note && <p role="status" className="text-lg font-medium">{note}</p>}
        <Button className="min-h-16 w-full text-xl" disabled={hearingState !== 'idle'} onClick={() => void hear()}>
          {hearingState === 'recording' ? 'Listening to them now' : hearingState === 'reading' ? 'Reading...' : 'Listen again'}
        </Button>
        <Card>
          <h2 className="font-display text-xl font-semibold">Say this aloud for me</h2>
          <div className="space-y-3">
            {replies.map((r) => (
              <button key={r} type="button" onClick={() => say(r)} className="w-full cursor-pointer rounded-xl border border-line px-5 py-4 text-left text-lg font-medium hover:border-slate-400">
                {r}
              </button>
            ))}
          </div>
          <form className="flex gap-3" onSubmit={(e) => { e.preventDefault(); say(draft); }}>
            <input
              aria-label="Type a reply"
              placeholder="Type a reply"
              value={draft}
              maxLength={MAX_REPLY_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-400 bg-transparent px-3.5 py-2.5 dark:border-slate-600"
            />
            <Button type="submit" disabled={!draft.trim()}>Say it</Button>
          </form>
        </Card>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Speech is sent to Google Gemini only while you listen here. AI can mishear. Check important details in writing.
        </p>
        <Button tone="quiet" onClick={() => { setTalking(false); setLines([]); setNote(null); }}>Done</Button>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 aria-live="polite" className="font-display text-5xl font-bold">
        {phase === 'on' ? (stalled ? 'Not listening' : 'Listening for you') : phase === 'loading' ? 'Getting ready' : 'Ready when you are'}
      </h1>
      {phase === 'on' && stalled && (
        <div className="rounded-xl bg-[#8E1F19] p-6 text-lg font-medium text-white">
          The microphone has gone quiet. You will not get alerts. Stop, then start again.
        </div>
      )}
      {phase === 'on' ? (
        <>
          <p className="text-lg">Leave this page open and the phone plugged in. Put it where you can see or feel it.</p>
          <p data-testid="hearing" className="text-slate-600 dark:text-slate-300">Hearing now: {label || 'nothing clear'}</p>
          <Button className="w-full" disabled={hearingState !== 'idle'} onClick={() => { setTalking(true); void hear(); }}>
            {hearingState === 'reading' ? 'Reading...' : 'Read what someone is saying'}
          </Button>
          <div className="flex flex-wrap gap-3">
            <Button tone="quiet" onClick={() => setAlert('door')}>Try the door alert</Button>
            <Button tone="quiet" onClick={stop}>Stop listening</Button>
          </div>
        </>
      ) : (
        <Card>
          <p className="text-lg">
            Your phone listens for a fire alarm, a knock and a doorbell. This part works on the phone itself, and the sound is not sent anywhere.
          </p>
          <Button className="w-full" disabled={phase === 'loading'} onClick={start}>
            {phase === 'loading' ? 'Loading the sound model' : 'Start listening'}
          </Button>
        </Card>
      )}
      <Card>
        <h2 className="font-display text-xl font-semibold">{plan.route.length ? 'Your way out is saved' : 'Save your way out'}</h2>
        {plan.route.length ? (
          <ol className="list-inside list-decimal text-lg">{plan.route.map((s, i) => <li key={i}>{s}</li>)}</ol>
        ) : (
          <p className="text-lg">In a fire alarm, the phone will show or speak your own exit steps.</p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button tone={plan.route.length ? 'quiet' : 'main'} onClick={() => setPlanning(true)}>{plan.route.length ? 'Change it' : 'Add my way out'}</Button>
          {plan.route.length > 0 && <Button tone="quiet" onClick={() => { setPractice(true); setAlert('fire'); }}>Practise the alarm</Button>}
        </div>
      </Card>
      {error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{error}</p>}
      <button type="button" className="cursor-pointer underline" onClick={() => { stop(); onLeave(); }}>Back</button>
    </Shell>
  );
}
