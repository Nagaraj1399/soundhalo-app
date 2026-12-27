import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { burn, smokeOrder, STAIRS, trapClub, type Fire, type Frame } from '../shared/burn';
import { DEADLY, hunt, type Tried } from '../shared/hunt';
import { DEFAULT_HALL } from '../shared/hall';
import { createCrowdSimulation, snapshotCrowd, stepCrowd, type CrowdSimulation } from '../shared/crowd';
import { LazyClub } from '../twin/LazyClub';
import { drawPlan, drawTile, fixed, S } from './Burn';

/** The one-minute film. The wall is the real search and the crowd is the real simulation, both run while it plays. */
export const LINES: { id: string; at: number; end: number; text: string; box?: 'here' | 'away' }[] = [
  { id: 'goa', at: 2.6, end: 12.3, text: 'In December 2025, a nightclub fire in Goa killed 25 people. Some ran down to a kitchen that had no way out.' },
  { id: 'ai', at: 12.9, end: 20.6, text: 'So our AI looks for the trap first. Before opening night, it burns a simulated club 1,000 times.' },
  { id: 'learn', at: 20.9, end: 25.8, text: 'It learns from every fire, and picks a worse one. Watch the wall turn red.' },
  { id: 'fix', at: 26.2, end: 35, text: 'Then it tells the owner what to repair. A second kitchen door, and no locked doors.' },
  { id: 'but', at: 35.5, end: 38.5, text: 'And if a real fire starts, and the power dies?' },
  { id: 'here', at: 39.2, end: 42.2, text: 'Fire. The way out is here. Come to my voice.', box: 'here' },
  { id: 'box', at: 42.6, end: 49.5, text: 'Every door has its own battery box. No internet. No Wi-Fi. It hears the alarm, and it speaks.' },
  { id: 'turn', at: 50, end: 54.4, text: 'Smoke at the main door. That box turns red, and sends people back.' },
  { id: 'away', at: 54.6, end: 57.9, text: 'Not this way. There is no way out here. Turn back.', box: 'away' },
  { id: 'nums', at: 58.3, end: 63.9, text: '' },
  { id: 'end', at: 64.6, end: 68.5, text: '' },
];
const PLAN = 3;
const WALL = 12.6;
const LEARN = 19;
const FULL = 25.6;
const DOOR = 29.2;
const UNLOCK = 31.4;
const CLUB = 35.2;
const FIRE = 36.5;
const DARK = 38.4;
const END = 64.2;
const STOP = 68.5;
const COUNT = 80;
const rate = (t: number) => (t < 39 ? 0.35 : t < 50 ? 1.02 : 1.3);
const TRAP: Fire = { start: STAIRS + 10, pace: 5, lean: 2, locked: 'garden', cut: 0, dead: null };

// [second, camera x y z, look x y z, fov]. Two rows with nearly the same second make a cut.
const SHOTS: number[][] = [
  [0, 3.4, 3.4, 8.2, -0.4, 1.2, -2.2, 42], [PLAN, 2.2, 2.8, 6.9, -0.2, 1.3, -2.6, 42],
  [CLUB, 3.2, 3.6, 8.0, -0.2, 1.4, -2.6, 44], [DARK, 1.6, 6.2, 9.6, 0, 0.6, -1.4, 46], [42.4, 0.4, 9.4, 12.0, 0, 0.2, 0, 42],
  [42.41, -1.4, 2.8, 2.6, -8.6, 0.8, -0.2, 50], [46, -2.6, 3.2, 3.2, -8.8, 0.8, 0.2, 50],
  [46.01, 0, 8.6, 11.6, 0, 0.2, -0.2, 44], [49.6, 0.8, 8.0, 10.8, 0.8, 0.2, -0.2, 44],
  [49.61, 1.4, 4.6, 6.6, 8.2, 0.6, -0.4, 46], [58, 0.2, 6.4, 8.6, 5.4, 0.3, -0.4, 48],
  [58.01, 0.2, 11.8, 12.6, 0, 0, 0, 41], [END, -0.4, 12.0, 12.6, 0, 0, 0, 41],
  [END + 0.01, 3.0, 3.2, 8.4, 1.6, 1.8, -2.4, 44], [STOP, 1.8, 2.8, 7.2, 1.0, 1.9, -2.6, 44],
];
function shotAt(t: number): number[] {
  let i = 0;
  while (i < SHOTS.length - 2 && t >= SHOTS[i + 1][0]) i++;
  const a = SHOTS[i]; const b = SHOTS[i + 1];
  const u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])));
  const e = u * u * (3 - 2 * u);
  return a.slice(1).map((v, k) => v + (b[k + 1] - v) * e);
}

const club = trapClub();
const mended = trapClub({ kitchenDoor: true });
const PER = 40;
const T = 4;

/** Search and repairs, drawn up to second t. */
function Wall({ t }: { t: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const run = useRef<{ gen: Generator<Tried>; all: Tried[]; drawn: string }>({ gen: hunt(club, 1000, 77), all: [], drawn: '' });
  const want = Math.round(t < LEARN ? (250 * Math.max(0, t - WALL - 0.3)) / (LEARN - WALL - 0.3) : 250 + (750 * Math.min(1, (t - LEARN) / (FULL - LEARN))));
  const fixes = { door: t >= DOOR, unlock: t >= UNLOCK };
  const mode = `${fixes.door}${fixes.unlock}`;
  const [deadly, setDeadly] = useState(0);
  useEffect(() => {
    const R = run.current; const ctx = cv.current!.getContext('2d')!;
    if (want < R.all.length) { R.gen = hunt(club, 1000, 77); R.all = []; ctx.clearRect(0, 0, 9999, 9999); }
    while (R.all.length < want) {
      const n = R.gen.next(); if (n.done) break;
      drawTile(ctx, R.all.push(n.value) - 1, PER, T, n.value.fire, n.value.result.caught, smokeOrder(n.value.fire, club));
    }
    if (want >= 1000 && mode !== R.drawn && fixes.door) {
      ctx.clearRect(0, 0, 9999, 9999);
      let d = 0;
      R.all.forEach((x, i) => { const f = fixed(x.fire, fixes); const r = burn(mended, f, 'boxes'); if (r.caught >= DEADLY) d++; drawTile(ctx, i, PER, T, f, r.caught, smokeOrder(f, mended)); });
      setDeadly(d);
    } else if (!fixes.door) setDeadly(R.all.filter((x) => x.result.caught >= DEADLY).length);
    R.drawn = mode;
  }, [want, mode]);
  return (
    <div className="absolute inset-0 flex items-start justify-between gap-[4cqw] bg-[#0f1210] px-[5cqw] pt-[6cqh]">
      <canvas ref={cv} width={43 * PER - 3} height={43 * 25 - 3} className="w-[62cqw] rounded-[0.8cqw]" />
      <div className="w-[24cqw] text-right">
        <p className="text-[1.9cqw] text-slate-300">Fires tried</p>
        <p className="font-display text-[6cqw] font-bold leading-none tabular-nums">{want.toLocaleString('en-IN')}</p>
        <p className="mt-[5cqh] text-[1.9cqw] text-slate-300">{fixes.door ? 'Deadly fires, after repairs' : 'Deadly fires found'}</p>
        <p className={`font-display text-[9cqw] font-bold leading-none tabular-nums ${fixes.unlock ? 'text-[#5dff9d]' : 'text-[#ff8a6b]'}`}>{deadly}</p>
        <p className="mt-[3cqh] text-[1.9cqw] font-semibold">{fixes.door && 'Second kitchen door ✓'}<br />{fixes.unlock && 'No locked doors ✓'}</p>
      </div>
    </div>
  );
}

/** The trap itself: smoke takes the only stair of an invented club. */
function Trap({ t }: { t: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const frames = useMemo(() => { const f: Frame[] = []; burn(club, TRAP, 'none', (_, x) => f.push(x)); return f; }, []);
  const k = Math.min(frames.length - 1, Math.max(0, Math.floor((t - PLAN - 1.2) * 4.2)));
  useEffect(() => { drawPlan(cv.current!.getContext('2d')!, club, TRAP, frames[k]); }, [k, frames]);
  return (
    <div className="absolute inset-0 flex justify-center bg-[#0f1210] pt-[3cqh]">
      <canvas ref={cv} width={S * 10} height={S * 10} className="h-[74cqh]" />
      <p className="absolute right-[4cqw] top-[5cqh] max-w-[17cqw] text-right text-[1.5cqw] text-slate-300">An invented club, not the plan of the real one</p>
    </div>
  );
}

export function ClubNight() {
  const film = useMemo(() => new URLSearchParams(location.search).has('film'), []);
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const [playing, setPlaying] = useState(!film);
  const make = () => createCrowdSimulation('with', { count: COUNT, seed: 202604, compliance: 0.7 });
  const sim = useRef<CrowdSimulation>(make());

  const advance = (s: number, h: number) => { if (s >= FIRE && s < END && sim.current.allOutAt === null) stepCrowd(sim.current, h * rate(s)); };
  useEffect(() => {
    if (!playing) return;
    let raf = 0; let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.08, Math.max(0, (now - prev) / 1000));
      prev = now;
      const s = tRef.current; const n = Math.min(STOP, s + dt);
      tRef.current = n;
      advance(s, dt);
      setT(n);
      if (n >= STOP) setPlaying(false);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const replay = () => { sim.current = make(); tRef.current = 0; setT(0); setPlaying(true); };
  useEffect(() => {
    if (!film) return;
    // Film mode: a recorder asks for exact seconds, so every frame is the same on any computer
    const w = window as unknown as { __filmT?: number; __clubFrame?: () => void; __seek?: (to: number) => void };
    w.__seek = (to: number) => {
      const h = 0.02;
      while (tRef.current < to - 1e-6) { advance(tRef.current, h); tRef.current += h; }
      w.__filmT = to;
      flushSync(() => setT(to));
      if (to < PLAN || to >= CLUB) w.__clubFrame?.();
    };
  }, [film]);

  const party = t < FIRE || t >= END;
  const calm = useMemo(() => make().agents, []);
  const snap = snapshotCrowd(sim.current);
  const line = LINES.find((l) => t >= l.at && t < l.end);
  const nums = t >= 58.4 && t < END;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white" style={{ containerType: 'size' }}>
      <LazyClub
        hall={DEFAULT_HALL} smoke={party ? [] : snap.smoke} agents={party ? calm : snap.agents} partyPhase={party}
        talkingExits={!party && t >= DARK} blackout={!party && t >= DARK} haloScreens lightGuide shot={shotAt(t)} fullCrowd={film}
        className="h-full w-full !rounded-none"
      />
      {t >= PLAN && t < WALL && <Trap t={t} />}
      {t >= WALL && t < CLUB && <Wall t={t} />}

      {nums && (
        <div className="absolute inset-x-0 top-0 flex justify-center gap-[9cqw] bg-gradient-to-b from-black via-black/85 to-transparent pb-[9cqh] pt-[4cqh] text-center">
          <div><div className="font-display text-[6cqw] font-bold leading-none text-[#ffb27a]">41 s</div><div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">without the boxes</div></div>
          <div><div className="font-display text-[6cqw] font-bold leading-none text-[#5dff9d]">27 s</div><div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">if 7 in 10 follow the boxes</div></div>
        </div>
      )}
      {(nums || line?.text) && (
        <div className="absolute inset-x-0 bottom-[4.5cqh] flex justify-center px-[6cqw]">
          <p className={`font-display rounded-[1.4cqw] px-[2.2cqw] py-[1.1cqw] text-center font-bold leading-snug ${nums ? 'bg-black/80 text-[max(13px,1.6cqw)]' : 'text-[max(17px,2.25cqw)]'} ${line?.box === 'here' ? 'bg-[#0b7a3a]' : line?.box === 'away' ? 'bg-[#b3140c]' : 'bg-black/80'}`} style={{ textWrap: 'balance' }}>
            {nums ? 'Time until the last of 80 people is out. One simulated crowd, invented people.' : line!.text}
          </p>
        </div>
      )}

      {t >= END && (
        <div className="absolute inset-y-0 right-0 flex w-[62cqw] flex-col justify-center bg-gradient-to-l from-black via-black/90 to-transparent pl-[12cqw] pr-[3cqw]">
          <p className="font-display text-[6.4cqw] font-bold leading-[0.98]">Burn the club before it opens.</p>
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
