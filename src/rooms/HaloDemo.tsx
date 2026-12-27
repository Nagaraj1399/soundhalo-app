import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_HALL, cellIndex } from '../shared/hall';
import { createCrowdSimulation, stepCrowd, type CrowdMode, type CrowdSimulation } from '../shared/crowd';
import { LazyClub } from '../twin/LazyClub';
import { ClubSound } from '../lib/clubSound';

/**
 * The club in 3D, with the visitor in charge of the fire.
 * Every person moves by the crowd simulation. Two seconds into the fire the mains power fails:
 * music, party lights and screens die, and only the battery boxes at the doors go on.
 */
const COUNT = 80;
const FOLLOW = 0.7;
const PACE = 1.4; // the show runs a little faster than the clock it prints
const FIRE = [cellIndex(6, 1), cellIndex(7, 1)];
const exitCell = (id: string) => DEFAULT_HALL.exits.find((e) => e.id === id)!.cell;
const MAIN = exitCell('main');
const GARDEN = exitCell('garden');

type Stage = 'ready' | 'party' | 'fire' | 'done';
interface Mark { at: number; smoke: number[] }

const fresh = (mode: CrowdMode) => createCrowdSimulation(mode, { count: COUNT, seed: 202604, compliance: FOLLOW });

export function HaloDemo() {
  const [stage, setStage] = useState<Stage>('ready');
  const [mode, setMode] = useState<CrowdMode>('with');
  const [smoke, setSmoke] = useState<number[]>([]);
  const [dark, setDark] = useState(false);
  const [hud, setHud] = useState({ out: 0, time: 0 });
  const [times, setTimes] = useState<{ with?: number; without?: number }>({});
  const sim = useRef<CrowdSimulation>(fresh('with'));
  const smokeRef = useRef<number[]>([]);
  const marks = useRef<Mark[]>([]);
  const sound = useRef<ClubSound | null>(null);
  const timers = useRef<number[]>([]);
  const portrait = useMemo(() => window.innerWidth < window.innerHeight, []);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  const stopTimers = () => { for (const t of timers.current) window.clearTimeout(t); timers.current = []; };
  useEffect(() => () => { stopTimers(); sound.current?.close(); }, []);

  const clearSide = (s: number[]): 'left' | 'right' | null => {
    const left = !s.includes(GARDEN);
    const right = !s.includes(MAIN);
    return left === right ? null : left ? 'left' : 'right';
  };
  const anyClear = (s: number[]) => DEFAULT_HALL.exits.some((e) => !s.includes(e.cell));

  const putSmoke = (next: number[]) => {
    smokeRef.current = next;
    setSmoke(next);
  };

  const party = () => {
    stopTimers();
    sound.current ??= new ClubSound();
    sound.current.setMusic(true);
    sim.current = fresh('with');
    marks.current = [];
    putSmoke([]);
    setMode('with');
    setDark(false);
    setTimes({});
    setHud({ out: 0, time: 0 });
    setStage('party');
  };

  const ignite = (m: CrowdMode, start = FIRE) => {
    stopTimers();
    const s = sound.current;
    sim.current = fresh(m);
    setMode(m);
    setHud({ out: 0, time: 0 });
    setDark(false);
    putSmoke(m === 'without' ? marks.current[0].smoke : start);
    if (m === 'with') marks.current = [{ at: 0, smoke: start }];
    setStage('fire');
    later(m === 'without' ? 300 : 1500, () => {
      setDark(true);
      s?.setMusic(false);
      if (m === 'without') { void s?.say('without'); return; }
      const say = () => { void s?.say('here', clearSide(smokeRef.current)).then(() => s?.call(clearSide(smokeRef.current) ?? 'left')); };
      later(600, say);
    });
  };

  /** Smoke comes or goes in one place while people are running. */
  const toggleSmoke = (cell: number, also: number[] = []) => {
    const before = smokeRef.current;
    const next = before.includes(cell) ? before.filter((c) => c !== cell) : [...before, cell, ...also].slice(-12);
    if (!next.length) return;
    putSmoke(next);
    marks.current.push({ at: sim.current.time, smoke: next });
    const s = sound.current;
    const isDoor = DEFAULT_HALL.exits.some((e) => e.cell === cell);
    if (!isDoor || !next.includes(cell)) return;
    if (!anyClear(next)) void s?.say('none');
    else void s?.say('away', cell === GARDEN ? 'left' : 'right').then(() => s?.say('here', clearSide(smokeRef.current))).then(() => s?.call(clearSide(smokeRef.current) ?? 'left'));
  };
  const toggleRef = useRef(toggleSmoke);
  toggleRef.current = toggleSmoke;

  useEffect(() => {
    if (stage !== 'fire') return;
    let raf = 0;
    let prev = performance.now();
    let shown = 0;
    let debt = 0;
    const followMarks = (S: CrowdSimulation) => {
      if (mode === 'without') {
        const m = marks.current.filter((k) => k.at <= S.time + 1e-6).at(-1);
        if (m && m.smoke !== smokeRef.current) putSmoke(m.smoke);
      } else if (marks.current.length === 1 && S.time >= 12) {
        toggleRef.current(MAIN, [cellIndex(9, 2)]); // nobody touched anything: the fire spreads, so everyone sees a box change its mind
      }
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.3, Math.max(0, (now - prev) / 1000));
      prev = now;
      const S = sim.current;
      // Fixed steps, so the same fire gives the same seconds on every computer
      debt = Math.min(0.5, debt + dt * PACE);
      while (debt >= 0.05) {
        debt -= 0.05;
        followMarks(S);
        stepCrowd(S, 0.05, smokeRef.current);
      }
      if (now - shown > 120) {
        shown = now;
        setHud({ out: S.agents.filter((a) => a.exitedAt !== null).length, time: S.time });
      }
      if (S.allOutAt !== null) {
        const t = S.allOutAt;
        setHud({ out: COUNT, time: t });
        setTimes((p) => ({ ...p, [mode]: t }));
        setStage('done');
        void sound.current?.say('out');
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stage, mode]);

  const calm = stage === 'ready' || stage === 'party';
  const boxes = mode === 'with';
  const stuck = stage === 'fire' && !anyClear(smoke);
  const btn = 'min-h-12 cursor-pointer rounded-xl px-5 text-base font-semibold sm:text-lg';
  const plain = `${btn} bg-white/12 backdrop-blur hover:bg-white/20`;
  const doorBtn = (cell: number, name: string) => (
    <button type="button" aria-pressed={smoke.includes(cell)} onClick={() => toggleSmoke(cell)} className={`${btn} ${smoke.includes(cell) ? 'bg-red-700' : 'bg-[#ff5a2b] text-[#250700]'}`}>
      {smoke.includes(cell) ? `Clear the ${name}` : `Smoke at the ${name}`}
    </button>
  );
  const caption = stuck
    ? 'No door is clear. Stay low. Follow the staff.'
    : stage === 'fire' && !boxes
      ? 'The same fire and the same dark, with no boxes. Most people run to the door they came in by.'
      : stage === 'fire' && smoke.includes(MAIN) && !smoke.includes(GARDEN)
        ? 'Smoke at the main door. That box turns red and tells people to go back.'
        : stage === 'fire'
          ? dark ? 'The power is gone. The boxes run on battery, and every clear door calls.' : 'A fire starts.'
          : '';

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white">
      <LazyClub
        hall={DEFAULT_HALL}
        smoke={smoke}
        agents={sim.current.agents}
        partyPhase={calm}
        talkingExits={boxes && dark}
        haloScreens
        lightGuide
        blackout={dark}
        shot={stage === 'ready' || stage === 'party' ? (portrait ? [0.5, 5.2, 10.5, 0, 0.9, -2.5] : [2.6, 4.4, 8.6, -0.2, 1.0, -2.4]) : undefined}
        onCellClick={stage === 'party' ? (c) => ignite('with', [c]) : stage === 'fire' && boxes ? (c) => toggleSmoke(c) : undefined}
        niceCrowd
        className="h-full w-full !rounded-none"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 bg-gradient-to-b from-black/75 to-transparent p-4 sm:p-6">
        <a href="/" className="pointer-events-auto font-display text-lg font-bold hover:underline sm:text-xl">SoundHalo</a>
        {!calm && (
          <dl className="flex gap-6 text-right">
            <div>
              <dt className="text-sm text-slate-200">People out</dt>
              <dd className="font-display text-3xl font-bold tabular-nums sm:text-5xl">{hud.out}<span className="text-lg text-slate-300 sm:text-2xl"> of {COUNT}</span></dd>
            </div>
            <div>
              <dt className="text-sm text-slate-200">Seconds</dt>
              <dd className="font-display w-[2.6ch] text-3xl font-bold tabular-nums sm:text-5xl">{Math.round(hud.time)}</dd>
            </div>
          </dl>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 bg-gradient-to-t from-black via-black/70 to-transparent px-4 pb-5 pt-16 text-center sm:pb-7">
        {stage === 'ready' && (
          <>
            <h1 className="font-display text-4xl font-bold sm:text-6xl">What happens when the power goes?</h1>
            <button type="button" onClick={party} className={`${btn} min-h-14 bg-[#39ff88] px-8 text-[#04230f]`}>Start the music</button>
          </>
        )}
        {stage === 'party' && (
          <>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => ignite('with')} className={`${btn} min-h-14 bg-[#ff5a2b] px-8 text-[#250700]`}>Start a fire</button>
            </div>
          </>
        )}
        {stage === 'fire' && (
          <>
            <p role="status" className="font-display max-w-4xl text-xl font-bold sm:text-3xl" style={{ textWrap: 'balance' }}>{caption}</p>
            {boxes && (
              <div className="flex flex-wrap justify-center gap-2">
                {doorBtn(GARDEN, 'garden door')}
                {doorBtn(MAIN, 'main door')}
              </div>
            )}
          </>
        )}
        {stage === 'done' && (
          <>
            <div className="flex flex-wrap justify-center gap-x-14 gap-y-2" role="status">
              {times.with !== undefined && (
                <p><span className="font-display block text-6xl font-bold text-[#5dff9d] sm:text-8xl">{Math.round(times.with)} s</span><span className="text-lg font-semibold">with the boxes</span></p>
              )}
              {times.without !== undefined && (
                <p><span className="font-display block text-6xl font-bold text-[#ffb27a] sm:text-8xl">{Math.round(times.without)} s</span><span className="text-lg font-semibold">without</span></p>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {times.without === undefined && <button type="button" onClick={() => ignite('without')} className={`${btn} bg-[#39ff88] text-[#04230f]`}>Same fire without the boxes</button>}
              <button type="button" onClick={party} className={plain}>Start again</button>
            </div>
          </>
        )}
        <p className="text-sm text-slate-300">
          {stage === 'party' ? 'Or tap any spot on the floor.' : 'Simulated people. We assume 7 in 10 follow the boxes, still to be tested with a real crowd.'}
        </p>
      </div>
    </main>
  );
}
