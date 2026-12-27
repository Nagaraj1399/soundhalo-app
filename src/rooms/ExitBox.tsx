import { useEffect, useRef, useState } from 'react';
import { loadClassifier, PhoneListener } from '../lib/listener';
import { fetchNano, findBrain, hearSound, hearText, type Brain } from '../lib/nano';
import { ClubSound } from '../lib/clubSound';
import { signFor, type Heard } from '../shared/mind';

/**
 * The program inside one door box, so anybody can test it in a browser before the hardware exists.
 * Once open it needs no network. Two AIs live here: YAMNet hears smoke alarms, and a language AI
 * understands what people shout. It is Gemini Nano where Chrome has it, else our own 32 KB net.
 * Neither can turn a door green. They can only close it.
 */
type Place = 'door' | 'stairs';
type Mode = 'asleep' | 'power' | 'here' | 'away';
interface Battery extends EventTarget { charging: boolean; level: number }
interface Rec { lang: string; processLocally?: boolean; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void }
const ALARM = ['Smoke detector, smoke alarm', 'Fire alarm'];
const Speech = (globalThis as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
const SHOUTS = ['This door is locked!', 'दरवाज़ा नहीं खुल रहा!', 'இங்க புகை வருது!', 'My friend is still inside!'];
const TOLD: Record<Heard, string> = {
  shut: 'The door does not open. It turns red and sends people on.', smoke: 'Smoke here. It turns red and sends people on.',
  help: 'Somebody needs help. It answers, and keeps the call for the staff.', clear: 'Somebody says the way is open. A person’s word can never turn a red door green, only its sensors can.',
  other: 'Nothing about this door. It changes nothing.',
};
const NAME: Record<Brain, string> = { 'nano-ears': 'Gemini Nano', nano: 'Gemini Nano', net: 'our 32 KB net' };

/** The whole playbook of a box. Fire first, then power, then sleep. */
export function boxMode(place: Place, s: { fire: boolean; smoke: boolean; power: boolean; shut?: boolean; reports?: Heard[] }): Mode {
  if (s.fire) return signFor({ deadEnd: place === 'stairs', smoke: s.smoke, shut: Boolean(s.shut) }, s.reports ?? []) === 'away' ? 'away' : 'here';
  return s.power || place === 'stairs' ? 'asleep' : 'power';
}

export function ExitBox() {
  const [place, setPlace] = useState<Place>('door');
  const [on, setOn] = useState(false);
  const [power, setPower] = useState(true);
  const [level, setLevel] = useState<number | null>(null);
  const [fire, setFire] = useState(false);
  const [smoke, setSmoke] = useState(false);
  const [reports, setReports] = useState<Heard[]>([]);
  const [last, setLast] = useState<{ text: string; heard: Heard; by: Brain } | null>(null);
  const [brain, setBrain] = useState<Brain>('net');
  const [later, setLater] = useState<false | true | number>(false);
  const [text, setText] = useState('');
  const [mic, setMic] = useState<'' | 'on' | 'thinking'>('');
  const [note, setNote] = useState('');
  const [ears, setEars] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [answer, setAnswer] = useState(0);
  const answered = useRef(0);
  const sound = useRef<ClubSound | null>(null);
  const listener = useRef<PhoneListener | null>(null);
  const mode = on ? boxMode(place, { fire, smoke, power, reports }) : 'asleep';

  useEffect(() => {
    const f = () => setOnline(navigator.onLine);
    addEventListener('online', f); addEventListener('offline', f);
    void findBrain().then((b) => { setBrain(b.brain); setLater(b.later); });
    return () => { removeEventListener('online', f); removeEventListener('offline', f); listener.current?.stop(); sound.current?.close(); };
  }, []);

  useEffect(() => {
    if (!on) return;
    let b: Battery | null = null;
    const read = () => { if (b) { setPower(b.charging); setLevel(Math.round(b.level * 100)); } };
    (navigator as unknown as { getBattery?: () => Promise<Battery> }).getBattery?.().then((v) => {
      b = v; read(); v.addEventListener('chargingchange', read); v.addEventListener('levelchange', read);
    }).catch(() => undefined);
    return () => { b?.removeEventListener('chargingchange', read); b?.removeEventListener('levelchange', read); };
  }, [on]);

  // Say it, again and again, in English and Hindi, with a wide-band burst between so ears can find the door
  useEffect(() => {
    const s = sound.current;
    if (!s || mode === 'asleep' || mic === 'on') { s?.hush(); return; }
    let live = true;
    const loop = async () => {
      if (answer > answered.current) { answered.current = answer; await s.say('help'); if (live) await s.say('help_hi'); }
      while (live) {
        if (mode === 'power') { await s.say('power'); if (!live) return; await s.rest(12_000); continue; }
        await s.say(mode); if (!live) return;
        if (mode === 'here') { s.call('both'); await s.rest(900); if (!live) return; }
        await s.say(mode === 'here' ? 'here_hi' : 'away_hi'); if (!live) return;
        if (mode === 'here') s.call('both');
        await s.rest(1400);
      }
    };
    void loop();
    return () => { live = false; s.hush(); };
  }, [mode, mic, answer]);

  const begin = async () => {
    sound.current ??= new ClubSound(false);
    setOn(true); setFire(true);
    try {
      await loadClassifier();
      const l = new PhoneListener();
      let heard = 0;
      await l.start((w) => {
        const sc = Math.max(0, ...w.scores.filter((x) => ALARM.includes(x.label)).map((x) => x.score));
        heard = sc > 0.35 ? heard + 1 : Math.max(0, heard - 1);
        if (heard >= 4) setFire(true); // about a second of real alarm sound, not one beep
      }, () => setEars(false));
      listener.current = l;
      setEars(true);
    } catch { setEars(false); }
  };
  const take = (t: string, heard: Heard, by: Brain) => {
    setLast({ text: t, heard, by }); setNote('');
    if (heard === 'shut' || heard === 'smoke') setReports((r) => [...r, heard]);
    if (heard === 'help') setAnswer((n) => n + 1);
  };
  const tell = async (t: string) => { if (!t.trim()) return; const r = await hearText(t, brain); take(t, r.heard, r.by); setText(''); };
  const listen = async () => {
    setNote('');
    if (brain === 'nano-ears') {
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(st); const parts: Blob[] = [];
        rec.ondataavailable = (e) => parts.push(e.data);
        const done = new Promise<void>((r) => { rec.onstop = () => r(); });
        setMic('on'); rec.start(); setTimeout(() => rec.stop(), 4000); await done; st.getTracks().forEach((t) => t.stop()); setMic('thinking');
        const buf = await sound.current!.ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
        take('Your voice', await hearSound(buf), 'nano-ears');
      } catch { setNote('The microphone or the AI did not start. Type it instead.'); }
      setMic(''); return;
    }
    if (!Speech) { setNote('This browser cannot turn speech into text. Type it instead.'); return; }
    const r = new Speech(); r.lang = 'en-IN';
    let got = false;
    r.onresult = (e) => { got = true; void tell(e.results[0][0].transcript); };
    r.onerror = () => setNote(navigator.onLine ? 'It did not hear words. Try again, or type it.' : 'Speech to text in this browser needs a network. Type it instead.');
    r.onend = () => { setMic(''); if (!got) setNote((n) => n || 'It did not hear words. Try again, or type it.'); };
    setMic('on'); r.start();
  };
  const download = async () => {
    setLater(0.001);
    try { await fetchNano((p) => setLater(Math.max(0.001, p))); const b = await findBrain(); setBrain(b.brain); setLater(false); } catch { setLater(true); setNote('Gemini Nano did not download. The small net goes on.'); }
  };

  const look = {
    asleep: { bg: 'bg-[#0f1210]', word: on ? 'Ready' : 'Cut everything. The AI stays on' },
    power: { bg: 'bg-[#3a3a2a]', word: 'Power is out' },
    here: { bg: 'bg-[#0d7f3f]', word: 'Way out' },
    away: { bg: 'bg-[#a8130c]', word: 'Not this way' },
  }[mode];
  const btn = 'min-h-12 cursor-pointer rounded-xl px-5 text-base font-semibold sm:text-lg';
  const chip = (v: boolean) => `${btn} ${v ? 'bg-white text-black' : 'bg-black/35 text-white hover:bg-black/50'}`;

  return (
    <main className={`flex min-h-dvh flex-col justify-between gap-8 p-5 text-white sm:p-8 ${look.bg}`}>
      <header className="flex items-center justify-between gap-4 text-base">
        <a href="/" className="font-display text-lg font-bold hover:underline">SoundHalo</a>
        {on && <p className="text-right tabular-nums">{power ? 'Mains power' : 'On battery'}{level !== null && ` ${level}%`} · {online ? 'Online' : 'No network'} · AI: {NAME[brain]}</p>}
      </header>
      <div className="text-center" role="status">
        <h1 className={`font-display mx-auto font-bold leading-none ${on ? 'text-6xl sm:text-9xl' : 'max-w-4xl text-4xl sm:text-7xl'}`}>{look.word}</h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg sm:text-xl">
          {!on ? 'This page runs the program of one battery box beside a door. Start it, turn off your Wi-Fi, and shout at it in English, Hindi or Tamil.'
            : last ? <>It heard “{last.text}”. {TOLD[last.heard]}</>
              : mode === 'asleep' ? 'It wakes when it hears a smoke alarm or when the power goes.'
                : mode === 'power' ? 'It gives light and waits. It does not promise a way out until it knows.'
                  : mode === 'here' ? 'Fire. No smoke here and the door opens, so it calls people. Now tell it something.' : place === 'stairs' ? 'These stairs lead nowhere. It sends people back.' : 'Smoke here. It sends people back.'}
        </p>
        {last && <p className="mt-2 text-base text-white/85">Understood by {NAME[last.by]}, inside this device.</p>}
      </div>
      <div className="mx-auto w-full max-w-3xl">
        {!on ? (
          <div className="flex flex-col items-center gap-5">
            <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Where is this box?">
              <button type="button" aria-pressed={place === 'door'} onClick={() => setPlace('door')} className={chip(place === 'door')}>At an exit door</button>
              <button type="button" aria-pressed={place === 'stairs'} onClick={() => setPlace('stairs')} className={chip(place === 'stairs')}>At stairs that lead nowhere</button>
            </div>
            <button type="button" onClick={() => void begin()} className={`${btn} min-h-14 bg-[#39ff88] px-9 text-[#04230f]`}>Start a fire at this door</button>
          </div>
        ) : (
          <>
            <form onSubmit={(e) => { e.preventDefault(); void tell(text); }} className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Shout something at the box" placeholder="Shout something at the box" maxLength={120} className="min-h-14 w-full min-w-0 shrink rounded-xl bg-white px-5 text-lg text-black placeholder:text-slate-600" />
              <button type="submit" className={`${btn} shrink-0 grow bg-black text-white sm:grow-0`}>Tell the box</button>
              <button type="button" disabled={mic !== ''} onClick={() => void listen()} className={`${btn} shrink-0 grow bg-white text-black disabled:opacity-60 sm:grow-0`}>{mic === 'on' ? 'Listening' : mic === 'thinking' ? 'Thinking' : 'Speak'}</button>
            </form>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {SHOUTS.map((t) => <button key={t} type="button" onClick={() => void tell(t)} className={chip(false)}>{t}</button>)}
            </div>
            <div className="mt-6 flex flex-wrap justify-center gap-2 border-t border-white/25 pt-5">
              <button type="button" aria-pressed={!power} onClick={() => setPower((p) => !p)} className={chip(!power)}>{power ? 'Pull the plug' : 'Power back'}</button>
              <button type="button" aria-pressed={fire} onClick={() => { setFire((f) => !f); setSmoke(false); setReports([]); setLast(null); }} className={chip(fire)}>{fire ? 'Stop the alarm' : 'Fire alarm'}</button>
              {fire && place === 'door' && <button type="button" aria-pressed={smoke} onClick={() => setSmoke((x) => !x)} className={chip(smoke)}>{smoke ? 'Smoke is gone' : 'Smoke sensor'}</button>}
              {reports.length > 0 && <button type="button" onClick={() => { setReports([]); setLast(null); }} className={chip(false)}>Staff checked: reset</button>}
            </div>
            <p role="status" className="mt-4 text-center text-base text-white/90">
              {note || (ears ? 'A second AI is listening for a smoke alarm. No sound leaves this device.' : '')}
            </p>
            {later !== false && (
              <p className="mt-2 text-center text-base">{later === true
                ? <button type="button" onClick={() => void download()} className="min-h-11 cursor-pointer font-semibold underline">Give this box a bigger brain: Gemini Nano, a large download inside Chrome</button>
                : `Chrome is getting Gemini Nano: ${Math.round(Number(later) * 100)}%`}</p>
            )}
          </>
        )}
        <p className="mt-5 text-center text-sm text-white/80">A test of the program, not a certified safety device. Smoke is a button here. In the real box we plan Gemma 4, Google’s open model that runs offline on a Raspberry Pi 5.</p>
      </div>
    </main>
  );
}
