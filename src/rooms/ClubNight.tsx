import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DEFAULT_HALL } from '../shared/hall';
import { createCrowdSimulation, snapshotCrowd, stepCrowd, type CrowdSimulation } from '../shared/crowd';
import { LazyClub } from '../twin/LazyClub';

/** The one-minute film: the club's own lights become the way out. The crowd always comes from the real simulation. */
const SEED = 202604;
const COUNT = 80;
const FOLLOW = 0.7;

/** Start and end second of every spoken line. */
export const LINES: { id: string; at: number; end: number; text: string }[] = [
  { id: 'one', at: 0.8, end: 5.3, text: 'Everybody in this club knows one door. The one they came in by.' },
  { id: 'run', at: 5.8, end: 11.4, text: 'In a fire, nobody looks at a phone. Nobody reads a sign. They run to that door.' },
  { id: 'smoke', at: 12.2, end: 16.4, text: 'Then smoke reaches it, and everybody has to turn back.' },
  { id: 'own', at: 17.5, end: 23, text: 'But this club already owns the strongest guide in the building. Its own party lights.' },
  { id: 'doors', at: 23.6, end: 30.9, text: 'Every night, between two songs, the lights rest on every way out.' },
  { id: 'fire', at: 31.8, end: 39.8, text: 'Now, a fire. The music stops. The same lights paint a path on the floor, and it moves to a clear door.' },
  { id: 'walk', at: 40.1, end: 46, text: 'Nothing to read. Nothing to hold. And a red light closes the door that leads nowhere.' },
  { id: 'turn', at: 46.4, end: 51.3, text: 'Smoke reaches the main door. The lights turn, and the crowd turns with them.' },
  { id: 'nums', at: 51.7, end: 57.8, text: '' },
  { id: 'end', at: 58.4, end: 63.5, text: '' },
];
const FIRE_A = 5.7;
const IDEA = 17.1;
const DOORS = 23.2;
const PARTY = 31.1;
const FIRE_B = 32.8;
const LEAD = 34.3;
const END = 57.9;
const STOP = 63.5;

const rateA = 1.85;
const rateB = (t: number) => (t < LEAD ? 0.2 : t < 46.2 ? 0.985 : t < 51.4 ? 0.95 : 1.65);

// [second, camera x y z, look x y z, fov]. Two rows with nearly the same second make a cut.
const SHOTS: number[][] = [
  [0, 3.4, 3.4, 8.2, -0.4, 1.2, -2.2, 42],
  [FIRE_A - 0.1, 2.0, 2.7, 6.6, -0.2, 1.3, -2.6, 42],
  [FIRE_A - 0.09, -4.6, 3.6, 6.0, 2.6, 0.7, -3.0, 46],
  [9.0, -2.0, 5.6, 7.6, 4.4, 0.4, -1.4, 44],
  [IDEA, 3.4, 6.2, 7.6, 7.6, 0.3, -0.2, 42],
  [IDEA + 0.01, -3.0, 1.5, 5.6, 0.6, 3.2, -3.2, 50],
  [DOORS, 0.6, 1.7, 6.2, 0.2, 3.0, -3.0, 50],
  [DOORS + 0.01, 0.8, 9.6, 12.6, 0, 0.2, 0.2, 44],
  [PARTY, -0.8, 9.0, 12.0, 0, 0.2, 0.2, 44],
  [PARTY + 0.01, 3.2, 3.6, 8.0, -0.2, 1.4, -2.6, 44],
  [LEAD - 0.2, 2.2, 4.0, 8.0, -0.6, 1.0, -2.0, 46],
  [36.5, 0.6, 8.4, 11.4, 0, 0.2, -0.2, 44],
  [40.0, 0.2, 10.0, 12.2, 0, 0.2, 0, 42],
  [40.01, -1.6, 2.5, 1.4, -8.2, 0.4, -2.6, 52],
  [42.6, -2.2, 2.7, 2.0, -8.5, 0.4, -2.0, 52],
  [42.61, 2.4, 3.0, 2.4, 8.4, 0.9, -5.0, 44],
  [46.1, 2.8, 3.1, 2.8, 8.4, 0.9, -5.0, 43],
  [46.11, 1.4, 5.6, 8.2, 7.2, 0.4, -1.0, 46],
  [51.4, -0.6, 8.0, 10.4, 3.4, 0.2, -0.6, 46],
  [53.2, 0.2, 11.8, 12.6, 0, 0, 0, 41],
  [END, -0.4, 12.0, 12.6, 0, 0, 0, 41],
  [END + 0.01, 3.0, 3.2, 8.4, 1.6, 1.8, -2.4, 44],
  [STOP, 1.8, 2.8, 7.2, 1.0, 1.9, -2.6, 44],
];
function shotAt(t: number): number[] {
  let i = 0;
  while (i < SHOTS.length - 2 && t >= SHOTS[i + 1][0]) i++;
  const a = SHOTS[i];
  const b = SHOTS[i + 1];
  const u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])));
  const e = u * u * (3 - 2 * u);
  return a.slice(1).map((v, k) => v + (b[k + 1] - v) * e);
}

export function ClubNight() {
  const film = useMemo(() => new URLSearchParams(location.search).has('film'), []);
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const [playing, setPlaying] = useState(!film);
  const make = (m: 'with' | 'without') => createCrowdSimulation(m, { count: COUNT, seed: SEED, compliance: FOLLOW });
  const simA = useRef<CrowdSimulation>(make('without'));
  const simB = useRef<CrowdSimulation>(make('with'));

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.08, Math.max(0, (now - prev) / 1000));
      prev = now;
      const s = tRef.current;
      const n = Math.min(STOP, s + dt);
      tRef.current = n;
      if (s >= FIRE_A && s < IDEA) stepCrowd(simA.current, dt * rateA);
      if (s >= FIRE_B && s < END && simB.current.allOutAt === null) stepCrowd(simB.current, dt * rateB(s));
      setT(n);
      if (n >= STOP) setPlaying(false);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const replay = () => {
    simA.current = make('without');
    simB.current = make('with');
    tRef.current = 0;
    setT(0);
    setPlaying(true);
  };
  useEffect(() => {
    if (!film) return;
    // Film mode: a recorder asks for exact seconds, so every frame is the same on any computer
    const w = window as unknown as { __filmT?: number; __clubFrame?: () => void; __seek?: (to: number) => void };
    w.__seek = (to: number) => {
      const h = 0.02;
      while (tRef.current < to - 1e-6) {
        const s = tRef.current;
        if (s >= FIRE_A && s < IDEA) stepCrowd(simA.current, h * rateA);
        if (s >= FIRE_B && s < END && simB.current.allOutAt === null) stepCrowd(simB.current, h * rateB(s));
        tRef.current = s + h;
      }
      w.__filmT = to;
      flushSync(() => setT(to));
      w.__clubFrame?.();
    };
  }, [film]);

  const second = t >= IDEA;
  const party = second ? t < FIRE_B || t >= END : t < FIRE_A;
  const calm = useMemo(() => make('without').agents, []);
  const snap = snapshotCrowd(second ? simB.current : simA.current);
  const line = LINES.find((l) => t >= l.at && t < l.end);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white" style={{ containerType: 'size' }}>
      <LazyClub
        hall={DEFAULT_HALL}
        smoke={party ? [] : snap.smoke}
        agents={party ? calm : snap.agents}
        partyPhase={party}
        talkingExits={second && !party}
        haloScreens
        lightGuide
        showDoors={t >= DOORS && t < PARTY}
        haloLead={second && t >= LEAD}
        shot={shotAt(t)}
        fullCrowd={film}
        className="h-full w-full !rounded-none"
      />

      {t >= 51.9 && t < END && (
        <div className="absolute inset-x-0 top-0 flex justify-center gap-[9cqw] bg-gradient-to-b from-black via-black/85 to-transparent pb-[9cqh] pt-[4cqh] text-center">
          <div>
            <div className="font-display text-[6cqw] font-bold leading-none text-[#ffb27a]">41 s</div>
            <div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">without the lights</div>
          </div>
          <div>
            <div className="font-display text-[6cqw] font-bold leading-none text-[#5dff9d]">27 s</div>
            <div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">7 in 10 follow the lights</div>
          </div>
        </div>
      )}
      {t >= 51.9 && t < END && (
        <p className="absolute bottom-[4.5cqh] left-1/2 w-max -translate-x-1/2 rounded-[1.2cqw] bg-black/80 px-[2cqw] py-[1cqw] text-center text-[max(13px,1.6cqw)] font-semibold">Time until the last of 80 people is out. One simulated crowd, invented people.</p>
      )}

      {line?.text && (
        <div className="absolute inset-x-0 bottom-[4.5cqh] flex justify-center px-[6cqw]">
          <p className="font-display rounded-[1.4cqw] bg-black/80 px-[2.2cqw] py-[1.1cqw] text-center text-[max(17px,2.25cqw)] font-bold leading-snug" style={{ textWrap: 'balance' }}>{line.text}</p>
        </div>
      )}

      {t >= END && (
        <div className="absolute inset-y-0 right-0 flex w-[56cqw] bg-gradient-to-l from-black via-black/80 to-transparent pl-[8cqw] pr-[3cqw] flex-col justify-center">
          <p className="font-display text-[7cqw] font-bold leading-[0.98]">In a fire,<br />follow the light.</p>
          <p className="mt-[3cqh] text-[max(14px,1.7cqw)] font-medium text-slate-200">SoundHalo by Team Prompt-ly &amp; Furious</p>
          <p className="mt-[1.5cqh] text-[max(12px,1.25cqw)] text-slate-300">Works beside fire alarms, exit signs and trained staff. It replaces none of them.</p>
        </div>
      )}

      {!film && (
        <div className="absolute right-3 top-3 flex gap-2">
          {!playing && <button type="button" onClick={replay} className="min-h-11 cursor-pointer rounded-xl bg-white px-4 font-semibold text-black">Play again</button>}
          <a href="/" className="grid min-h-11 place-items-center rounded-xl bg-black/60 px-4 font-semibold">Home</a>
        </div>
      )}
    </div>
  );
}
