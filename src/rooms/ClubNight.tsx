import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { DEFAULT_HALL } from '../shared/hall';
import { createCrowdSimulation, snapshotCrowd, stepCrowd, type CrowdAgent, type CrowdSimulation } from '../shared/crowd';
import { LazyClub } from '../twin/LazyClub';
import { HallMap2D } from '../twin/HallMap2D';

/** Halo Man explains SoundHalo inside the 3D club. The crowd always comes from the real simulation. */
const SEED = 202604;
const COUNT = 80;
const FOLLOW = 0.7;
const hasPhone = (a: CrowdAgent) => a.role !== 'guest' || a.followRoll < FOLLOW;

/** Start second of every spoken line. */
export const LINES: { id: string; at: number; end: number; text: string }[] = [
  { id: 'hi', at: 0.8, end: 5.9, text: "Hi. I'm Halo. I live in the screens and speakers this club already has." },
  { id: 'today', at: 6.3, end: 14.8, text: 'First, a fire without me. Nobody looks at a phone. They run to the door they came in by.' },
  { id: 'smoke', at: 15.3, end: 19.6, text: 'Then smoke reaches that door, and everybody has to turn back.' },
  { id: 'idea', at: 20.1, end: 25.1, text: 'But running people do one thing. They follow somebody. So let them follow me.' },
  { id: 'alarm', at: 25.6, end: 29.4, text: 'The fire alarm rings. The music stops by itself.' },
  { id: 'run', at: 29.8, end: 37.0, text: 'I am on every screen, running to a door that is clear. Just run where I run.' },
  { id: 'call', at: 37.4, end: 43.8, text: 'Cannot see me? I call from the speaker at that door. Cannot hear me? Your phone shakes in your pocket.' },
  { id: 'turn', at: 44.2, end: 49.1, text: 'Smoke reaches the main door. I turn around, and the crowd turns with me.' },
  { id: 'nums', at: 49.5, end: 56.3, text: '' },
  { id: 'ai', at: 56.8, end: 64.0, text: 'Before opening night, AI reads the floor plan. In a fire, tested rules choose the door.' },
  { id: 'end', at: 64.5, end: 71, text: '' },
];
const FIRE_A = 6.6;
const IDEA = 19.9;
const FIRE_B = 25.8;
const AI = 56.5;
const END = 64.2;
const STOP = 71;

const rateB = (t: number) => (t < 29.8 ? 0.15 : t < 37.2 ? 1 : t < 44.2 ? 0.575 : t < 49.3 ? 0.55 : 1.95);

// [second, camera x y z, look x y z, fov]. Two rows with nearly the same second make a cut.
const SHOTS: number[][] = [
  [0, 1.6, 1.75, 5.0, -0.1, 1.25, 0, 44],
  [6.2, 0.9, 1.7, 4.4, -0.1, 1.25, 0, 44],
  [6.21, -4.6, 3.2, 5.4, 2.6, 0.7, -3.4, 46],
  [9.0, -2.4, 5.4, 7.4, 4.0, 0.4, -1.6, 44],
  [14.8, 2.6, 6.6, 7.8, 7.4, 0.3, -0.4, 42],
  [IDEA, 3.6, 6.2, 7.2, 7.6, 0.3, -0.2, 42],
  [IDEA + 0.01, -1.4, 1.7, 4.6, 0, 1.25, 0, 42],
  [25.3, -0.8, 1.65, 3.9, 0, 1.3, 0, 42],
  [25.31, -3.2, 3.0, 5.8, 1.0, 1.2, -5.0, 48],
  [29.6, -1.6, 2.7, 4.6, -0.4, 1.7, -6.0, 48],
  [32.2, -0.6, 3.6, 5.4, -3.6, 1.2, -4.0, 50],
  [36.9, 0.8, 10.2, 11.6, -0.4, 0.3, -0.4, 43],
  [37.0, -4.4, 3.0, 4.4, -9.4, 0.9, -0.2, 46],
  [40.6, -5.2, 2.7, 3.4, -9.4, 0.9, -0.2, 46],
  [40.61, 2.0, 3.0, 6.6, 9.2, 0.8, 3.6, 46],
  [43.9, 1.2, 3.4, 6.2, 9.2, 0.8, 3.2, 46],
  [43.91, 1.6, 6.0, 7.6, 6.4, 0.7, -2.6, 48],
  [49.2, 0.4, 7.6, 9.6, 5.0, 0.4, -1.0, 48],
  [51, 0.2, 13.0, 12.8, 0, 0, 0, 40],
  [AI, -0.6, 13.2, 13.0, 0, 0, 0, 40],
  [AI + 0.01, -0.6, 1.7, 4.7, -1.0, 1.25, 0, 42],
  [END, -0.4, 1.65, 4.3, -0.8, 1.25, 0, 42],
  [END + 0.01, 1.7, 1.6, 4.9, 1.35, 1.15, 0, 42],
  [STOP, 1.4, 1.6, 4.4, 1.2, 1.15, 0, 42],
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
      if (s >= FIRE_A && s < IDEA) stepCrowd(simA.current, dt * 1.4);
      if (s >= FIRE_B && s < AI && simB.current.allOutAt === null) stepCrowd(simB.current, dt * rateB(s));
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
        if (s >= FIRE_A && s < IDEA) stepCrowd(simA.current, h * 1.4);
        if (s >= FIRE_B && s < AI && simB.current.allOutAt === null) stepCrowd(simB.current, h * rateB(s));
        tRef.current = s + h;
      }
      w.__filmT = to;
      flushSync(() => setT(to));
      w.__clubFrame?.();
    };
  }, [film]);

  const second = t >= IDEA;
  const party = second ? t < FIRE_B || t >= AI : t < FIRE_A;
  const calm = useMemo(() => make('without').agents.map((a) => ((Math.abs(a.x - 0.3) < 1.9 && a.z > -0.9) || (Math.abs(a.x) < 4 && a.z > 2) ? { ...a, exitedAt: 0 } : a)), []);
  const snap = snapshotCrowd(second ? simB.current : simA.current);
  const host =
    t < 6.2 ? { x: 0, z: 0, yaw: 0.2, pose: 'waving' as const }
      : t >= IDEA && t < 25.3 ? { x: 0, z: 0, yaw: -0.2, pose: t < 23 ? ('waving' as const) : ('running' as const), walked: (t - 23) * 2.6 }
        : t >= AI && t < END ? { x: 0.6, z: 0, yaw: 0.25, pose: 'waving' as const }
          : t >= END ? { x: 0, z: 0, yaw: 0.35, pose: 'running' as const, walked: t * 2.6 }
            : null;
  const line = LINES.find((l) => t >= l.at && t < l.end);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white" style={{ containerType: 'size' }}>
      <LazyClub
        hall={DEFAULT_HALL}
        smoke={party ? [] : snap.smoke}
        agents={party ? calm : snap.agents}
        partyPhase={party}
        talkingExits={second && !party}
        phoneExit={second ? (a: CrowdAgent) => (hasPhone(a) ? a.targetExitId : null) : undefined}
        haloScreens
        haloLead={second && t >= 27.4}
        haloHost={host}
        shot={shotAt(t)}
        fullCrowd={film}
        className="h-full w-full !rounded-none"
      />

      {t >= 49.6 && t < AI && (
        <div className="absolute inset-x-0 top-0 flex justify-center gap-[9cqw] bg-gradient-to-b from-black via-black/85 to-transparent pb-[9cqh] pt-[4cqh] text-center">
          <div>
            <div className="font-display text-[6cqw] font-bold leading-none text-[#ffb27a]">41 s</div>
            <div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">without Halo</div>
          </div>
          <div>
            <div className="font-display text-[6cqw] font-bold leading-none text-[#5dff9d]">27 s</div>
            <div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">7 in 10 follow Halo</div>
          </div>
        </div>
      )}
      {t >= 49.6 && t < AI && (
        <p className="absolute bottom-[4.5cqh] left-1/2 w-max -translate-x-1/2 rounded-[1.2cqw] bg-black/80 px-[2cqw] py-[1cqw] text-center text-[max(13px,1.6cqw)] font-semibold">Time until the last of 80 people is out. One simulated crowd, invented people.</p>
      )}

      {t >= AI && t < END && (
        <div className="absolute left-[4cqw] top-[12cqh] w-[40cqw]">
          <HallMap2D hall={DEFAULT_HALL} smoke={[]} closedExits={[]} className="w-full" />
        </div>
      )}

      {line?.text && (
        <div className="absolute inset-x-0 bottom-[4.5cqh] flex justify-center px-[6cqw]">
          <p className="font-display rounded-[1.4cqw] bg-black/80 px-[2.2cqw] py-[1.1cqw] text-center text-[max(17px,2.25cqw)] font-bold leading-snug" style={{ textWrap: 'balance' }}>{line.text}</p>
        </div>
      )}

      {t >= END && (
        <div className="absolute inset-y-0 right-0 flex w-[56cqw] bg-gradient-to-l from-black via-black/80 to-transparent pl-[8cqw] pr-[3cqw] flex-col justify-center">
          <p className="font-display text-[7cqw] font-bold leading-[0.98]">In a fire,<br />follow Halo.</p>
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
