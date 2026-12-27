import { useEffect, useRef, useState } from 'react';
import { CHECK_SECONDS, helpMessage, spokenAlarm, type SafetyPlan } from '../shared/safety';

/** Fire alarm screen: the guest's own way out, then a check that they got out. */
export function FireAlert({ plan, practice, onSafe, onSpeak }: {
  plan: SafetyPlan; practice: boolean; onSafe: () => void; onSpeak: (ms: number) => void;
}) {
  const [left, setLeft] = useState(CHECK_SECONDS);
  const [help, setHelp] = useState<'none' | 'sending' | 'sent' | 'failed' | 'practice'>('none');
  const asked = useRef(false);
  const [deadline] = useState(() => Date.now() + CHECK_SECONDS * 1000);

  const speak = (words: string) => {
    if (plan.mode !== 'hear' || !('speechSynthesis' in window)) return;
    onSpeak(1500 + words.length * 90);
    const u = new SpeechSynthesisUtterance(words);
    u.lang = 'en-IN';
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  const askForHelp = async () => {
    if (asked.current) return;
    asked.current = true;
    if (practice) {
      setHelp('practice');
      return;
    }
    setHelp('sending');
    try {
      const r = await fetch('/api/help', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plan), signal: AbortSignal.timeout(12_000),
      });
      if (!r.ok) throw new Error('not sent');
      setHelp('sent');
      speak('A help message was sent to your contact. ' + spokenAlarm(plan));
    } catch {
      asked.current = false;
      setHelp('failed');
      speak('The help message could not be sent. Call 112 if you can. ' + spokenAlarm(plan));
    }
  };

  useEffect(() => {
    const words = (practice ? 'This is practice. ' : '') + spokenAlarm(plan);
    speak(words);
    const again = window.setInterval(() => speak(words), Math.max(15_000, words.length * 95));
    return () => {
      window.clearInterval(again);
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (left === 0) return;
    const t = window.setInterval(() => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 500);
    return () => window.clearInterval(t);
  }, [left === 0, deadline]);
  useEffect(() => { if (left === 0) void askForHelp(); }, [left]);

  const status = {
    none: `If you do not tap in ${left} seconds, ${plan.contactName || 'your contact'} gets a message.`,
    sending: 'Sending a help message.',
    sent: `Help message sent${plan.contactName ? ` to ${plan.contactName}` : ''}.`,
    failed: 'The help message could not be sent. Call or text now.',
    practice: 'Practice only. In a real alarm the message would go now.',
  }[help];

  return (
    <div role="alertdialog" aria-labelledby="alert-title" aria-describedby="alert-action"
      className="on-signal flex min-h-screen flex-col justify-between gap-6 p-7 text-white" style={{ background: '#8E1F19' }}>
      <p className="text-lg font-semibold">{practice ? 'SoundHalo practice' : 'SoundHalo'}</p>
      <div className="space-y-5">
        <h1 id="alert-title" className="font-display text-6xl font-extrabold leading-none">Fire alarm</h1>
        <div id="alert-action" className="space-y-4">
          <p className="text-xl font-semibold">Leave now. Do not use the lift.</p>
          {plan.route.length ? (
            <ol className="space-y-2">
              {plan.route.map((s, i) => (
                <li key={i} className="flex gap-3 text-2xl font-bold leading-snug"><span aria-hidden="true">{i + 1}</span><span>{s}</span></li>
              ))}
            </ol>
          ) : (
            <p className="text-xl">No way out is saved. Leave with other people.</p>
          )}
          <p className="text-lg">If you meet smoke or heat, turn back.</p>
        </div>
      </div>
      <div className="space-y-3">
        <p data-testid="check" className="text-lg font-medium">{status}</p>
        <p className="sr-only" role="status">{help === 'none' ? '' : status}</p>
        <button type="button" autoFocus onClick={onSafe} className="min-h-24 w-full cursor-pointer rounded-3xl bg-white px-6 text-3xl font-bold text-slate-950">I am safe</button>
        {help === 'none' && (
          <button type="button" onClick={() => void askForHelp()} className="min-h-16 w-full cursor-pointer rounded-full border-2 border-white px-6 text-xl font-bold">I need help now</button>
        )}
        {!practice && (
          <div className="flex gap-3">
            <a href="tel:112" className="flex min-h-14 flex-1 items-center justify-center rounded-full border-2 border-white text-lg font-bold">Call 112</a>
            {plan.contactPhone && (
              <a href={`sms:${plan.contactPhone}?body=${encodeURIComponent(helpMessage(plan))}`} className="flex min-h-14 flex-1 items-center justify-center rounded-full border-2 border-white text-lg font-bold">Text contact</a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
