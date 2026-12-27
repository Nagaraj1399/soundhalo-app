import { useEffect, useRef, useState } from 'react';
import { loadClassifier, PhoneListener } from '../lib/listener';
import { ClubSound } from '../lib/clubSound';

/**
 * The program inside one battery box, so anybody can test it in a browser before the hardware exists.
 * After loading it needs no network: rules, voice and alarm model are all in the page.
 * AI is used for one thing here: hearing the smoke alarm. It never picks a door.
 */
type Place = 'door' | 'stairs';
type Mode = 'asleep' | 'power' | 'here' | 'away';
interface Battery extends EventTarget { charging: boolean; level: number }
const ALARM = ['Smoke detector, smoke alarm', 'Fire alarm'];

/** The whole playbook of a box. Fire first, then power, then sleep. */
export function boxMode(place: Place, s: { fire: boolean; smoke: boolean; power: boolean; shut?: boolean }): Mode {
  if (s.fire) return s.smoke || s.shut || place === 'stairs' ? 'away' : 'here';
  return s.power ? 'asleep' : place === 'stairs' ? 'asleep' : 'power';
}

export function ExitBox() {
  const [place, setPlace] = useState<Place>('door');
  const [on, setOn] = useState(false);
  const [power, setPower] = useState(true);
  const [real, setReal] = useState(false);
  const [level, setLevel] = useState<number | null>(null);
  const [fire, setFire] = useState(false);
  const [smoke, setSmoke] = useState(false);
  const [shut, setShut] = useState(false);
  const [ears, setEars] = useState<'off' | 'loading' | 'on' | 'none'>('off');
  const [online, setOnline] = useState(navigator.onLine);
  const sound = useRef<ClubSound | null>(null);
  const listener = useRef<PhoneListener | null>(null);
  const mode = on ? boxMode(place, { fire, smoke, power, shut }) : 'asleep';

  useEffect(() => {
    const f = () => setOnline(navigator.onLine);
    addEventListener('online', f); addEventListener('offline', f);
    return () => { removeEventListener('online', f); removeEventListener('offline', f); listener.current?.stop(); sound.current?.close(); };
  }, []);

  useEffect(() => {
    if (!on) return;
    let b: Battery | null = null;
    const read = () => { if (b) { setPower(b.charging); setLevel(Math.round(b.level * 100)); } };
    (navigator as unknown as { getBattery?: () => Promise<Battery> }).getBattery?.().then((v) => {
      b = v; setReal(true); read();
      v.addEventListener('chargingchange', read); v.addEventListener('levelchange', read);
    }).catch(() => undefined);
    const lock = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => void }> } }).wakeLock?.request('screen').catch(() => null);
    return () => { b?.removeEventListener('chargingchange', read); b?.removeEventListener('levelchange', read); void lock?.then((l) => l?.release()); };
  }, [on]);

  // Say it, again and again, in English and Hindi, with a wide-band burst between so ears can find the door
  useEffect(() => {
    const s = sound.current;
    if (!s || mode === 'asleep') { s?.hush(); return; }
    let live = true;
    const loop = async () => {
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
  }, [mode]);

  const begin = async () => {
    sound.current ??= new ClubSound(false);
    setOn(true);
    setEars('loading');
    try {
      await loadClassifier();
      const l = new PhoneListener();
      let heard = 0;
      await l.start((w) => {
        const sc = Math.max(0, ...w.scores.filter((x) => ALARM.includes(x.label)).map((x) => x.score));
        heard = sc > 0.35 ? heard + 1 : Math.max(0, heard - 1);
        if (heard >= 4) setFire(true); // about a second of real alarm sound, not one beep
      }, () => setEars('none'));
      listener.current = l;
      setEars('on');
    } catch { setEars('none'); }
  };

  const look = {
    asleep: { bg: 'bg-[#0f1210]', word: on ? 'Ready' : 'Inside a door box' },
    power: { bg: 'bg-[#3a3a2a]', word: 'Power is out' },
    here: { bg: 'bg-[#12a150]', word: 'Way out' },
    away: { bg: 'bg-[#b3140c]', word: 'Not this way' },
  }[mode];
  const btn = 'min-h-14 cursor-pointer rounded-xl px-5 text-lg font-semibold';
  const chip = (v: boolean) => `${btn} ${v ? 'bg-white text-black' : 'bg-black/35 text-white hover:bg-black/50'}`;

  return (
    <main className={`flex min-h-dvh flex-col justify-between gap-8 p-5 text-white sm:p-8 ${look.bg}`}>
      <header className="flex items-center justify-between text-base">
        <a href="/" className="font-display text-lg font-bold hover:underline">SoundHalo</a>
        {on && <p className="tabular-nums">{power ? 'Mains power' : 'On battery'}{level !== null && ` ${level}%`} · {online ? 'Online' : 'No network'}</p>}
      </header>
      <div className="text-center" role="status">
        <h1 className="font-display text-6xl font-bold leading-none sm:text-9xl">{look.word}</h1>
        <p className="mx-auto mt-5 max-w-xl text-xl">
          {!on ? 'A small box with a battery, a light, a speaker, a smoke sensor and a door sensor. This page runs its program.'
            : mode === 'asleep' ? (place === 'stairs' ? 'Kitchen stairs. It stays quiet until there is a fire.' : 'It wakes when it hears a smoke alarm or when the power goes.')
              : mode === 'power' ? 'It gives light and waits. It does not promise a way out until it knows.'
                : mode === 'here' ? 'Fire. No smoke here and the door opens, so it calls people.' : place === 'stairs' ? 'These stairs lead nowhere. It sends people back.' : shut ? 'The door does not open. It sends people back.' : 'Smoke here. It sends people back.'}
        </p>
      </div>
      <div className="mx-auto w-full max-w-2xl">
        {!on ? (
          <div className="flex flex-col items-center gap-5">
            <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Where is this box?">
              <button type="button" aria-pressed={place === 'door'} onClick={() => setPlace('door')} className={chip(place === 'door')}>At an exit door</button>
              <button type="button" aria-pressed={place === 'stairs'} onClick={() => setPlace('stairs')} className={chip(place === 'stairs')}>At stairs that lead nowhere</button>
            </div>
            <button type="button" onClick={() => void begin()} className={`${btn} bg-[#39ff88] px-9 text-[#04230f]`}>Start this box</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" aria-pressed={!power} onClick={() => setPower((p) => !p)} className={chip(!power)}>{power ? 'Pull the plug' : 'Power back'}</button>
              <button type="button" aria-pressed={fire} onClick={() => { setFire((f) => !f); setSmoke(false); }} className={chip(fire)}>{fire ? 'Stop the alarm' : 'Fire alarm'}</button>
              {fire && place === 'door' && <button type="button" aria-pressed={smoke} onClick={() => setSmoke((x) => !x)} className={chip(smoke)}>{smoke ? 'Smoke is gone' : 'Smoke at this door'}</button>}
              {place === 'door' && <button type="button" aria-pressed={shut} onClick={() => setShut((x) => !x)} className={chip(shut)}>{shut ? 'Unlock the door' : 'Lock the door'}</button>}
            </div>
            <p className="mt-4 text-center text-base text-white/85">
              {real ? 'Or unplug your charger for real. ' : ''}
              {ears === 'on' ? 'The AI is listening for a smoke alarm. The sound stays on this device.' : ears === 'loading' ? 'Getting its ears ready.' : ears === 'none' ? 'No microphone, so use the button.' : ''}
            </p>
          </>
        )}
        <p className="mt-4 text-center text-sm text-white/75">A test of the program, not a certified safety device. Smoke and the door sensor are buttons here.</p>
      </div>
    </main>
  );
}
