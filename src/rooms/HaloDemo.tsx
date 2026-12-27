import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_HALL, cellIndex } from '../shared/hall';
import { createCrowdSimulation, createSeededPopulation, stepCrowd, type CrowdAgent, type CrowdMode, type CrowdSimulation } from '../shared/crowd';
import { trapClub } from '../shared/burn';
import { BANK, burnNow, crowdFrom, fireBank } from '../shared/tonight';
import { LazyClub } from '../twin/LazyClub';
import { ClubSound } from '../lib/clubSound';
import { understand } from '../shared/mind';
import { AREAS, areaColor, countAreas, drawSeen, type Seen } from './cameraView';

/**
 * One night in the club, in 3D.
 * The club's own cameras count people and see a blocked door. Each time something changes,
 * 240 fires are burned with tonight's crowd. Then the visitor starts a fire, the cameras see smoke,
 * the mains power fails, the cameras go blind, and only the battery boxes at the doors go on.
 * The camera view here is drawn from the simulation. The real detector is on the /?eyes page.
 */
export const COUNT = 140;
const FOLLOW = 0.7;
const PACE = 1.6; // the show runs faster than the clock it prints
const FIRE = [cellIndex(6, 1), cellIndex(7, 1)];
const exitCell = (id: string) => DEFAULT_HALL.exits.find((e) => e.id === id)!.cell;
const MAIN = exitCell('main');
const GARDEN = exitCell('garden');
/** The demo club after its first repair: the kitchen has a second door. */
export const TONIGHT = trapClub({ kitchenDoor: true }).plan;
/** Guests inside, and the clock on the wall, while the evening fills up. */
export const FILL: [string, number][] = [['9:00 PM', 30], ['9:45 PM', 55], ['10:30 PM', 85], ['11:15 PM', 115], ['12:00 AM', COUNT]];

type Stage = 'ready' | 'party' | 'fire' | 'done';
interface Mark { at: number; smoke: number[]; shut: string[] }
/** What people shout during the fire. The small net in the box understands it, with no network. */
const SHOUTS = { garden: 'बगीचे का दरवाज़ा बंद है!', main: 'There is smoke at the main door!' };

const fresh = (mode: CrowdMode, closed: string[] = []) => createCrowdSimulation(mode, { count: COUNT, seed: 202604, compliance: FOLLOW, closedExits: closed });

export function HaloDemo() {
  const [stage, setStage] = useState<Stage>('ready');
  const [mode, setMode] = useState<CrowdMode>('with');
  const [step, setStep] = useState(0);
  const [crates, setCrates] = useState(false);
  const [everBlocked, setEverBlocked] = useState(false);
  const [smoke, setSmoke] = useState<number[]>([]);
  const [seenSmoke, setSeenSmoke] = useState(false);
  const [dark, setDark] = useState(false);
  const [hud, setHud] = useState({ out: 0, time: 0 });
  const [times, setTimes] = useState<{ with?: number; without?: number }>({});
  const pop = useMemo(() => createSeededPopulation(COUNT, 202604), []);
  const ids = useMemo(() => pop.map((a) => a.id), [pop]);
  const bank = useMemo(() => fireBank(TONIGHT), []);
  const sim = useRef<CrowdSimulation>(fresh('with'));
  const smokeRef = useRef<number[]>([]);
  const marks = useRef<Mark[]>([]);
  const closed = useRef<string[]>([]);
  const [heard, setHeard] = useState<{ text: string; does: string } | null>(null);
  const sound = useRef<ClubSound | null>(null);
  const timers = useRef<number[]>([]);
  const eyes = useRef<HTMLCanvasElement>(null);
  const eyesOn = useRef({ since: 0, on: false });
  const portrait = useMemo(() => window.innerWidth < window.innerHeight, []);

  const later = (ms: number, f: () => void) => { timers.current.push(window.setTimeout(f, ms)); };
  const stopTimers = () => { for (const t of timers.current) window.clearTimeout(t); timers.current = []; };
  useEffect(() => () => { stopTimers(); sound.current?.close(); }, []);

  const isShut = (cell: number, s: number[]) => s.includes(cell) || closed.current.some((id) => exitCell(id) === cell);
  const clearSide = (s: number[]): 'left' | 'right' | null => {
    const left = !isShut(GARDEN, s);
    const right = !isShut(MAIN, s);
    return left === right ? null : left ? 'left' : 'right';
  };
  const anyClear = (s: number[]) => DEFAULT_HALL.exits.some((e) => !isShut(e.cell, s));
  const putSmoke = (next: number[]) => { smokeRef.current = next; setSmoke(next); };

  const inside: CrowdAgent[] = useMemo(() => pop.slice(0, FILL[step][1]), [pop, step]);
  const party = stage === 'party';
  const calm = stage === 'ready' || party;
  // Tonight's crowd goes into the model, and the same 240 fires burn again
  const now = useMemo(() => (party ? burnNow({ ...TONIGHT, crowd: crowdFrom(inside, TONIGHT) }, crates ? 'garden' : null, bank) : null), [party, inside, crates, bank]);
  const free = useMemo(() => (party && crates ? burnNow({ ...TONIGHT, crowd: crowdFrom(inside, TONIGHT) }, null, bank) : now), [party, inside, crates, bank, now]);
  const areas = countAreas(party ? inside : sim.current.agents);

  const begin = () => {
    stopTimers();
    sound.current ??= new ClubSound();
    sound.current.setMusic(true);
    closed.current = [];
    sim.current = fresh('with');
    marks.current = [];
    putSmoke([]);
    setMode('with'); setDark(false); setSeenSmoke(false); setCrates(false); setEverBlocked(false);
    setTimes({}); setHud({ out: 0, time: 0 }); setStep(0);
    setStage('party');
    eyesOn.current = { since: performance.now(), on: true };
    for (let i = 1; i < FILL.length; i++) later(1800 * i, () => setStep(i));
    later(1800 * FILL.length + 700, () => {
      setCrates(true); setEverBlocked(true);
      later(900, () => void sound.current?.say('blocked'));
    });
  };

  const ignite = (m: CrowdMode, start = FIRE) => {
    stopTimers();
    const s = sound.current;
    setStep(FILL.length - 1);
    if (m === 'with') closed.current = crates ? ['garden'] : [];
    sim.current = fresh(m, closed.current);
    setMode(m);
    setHud({ out: 0, time: 0 });
    setDark(false); setSeenSmoke(false); setHeard(null);
    if (m === 'without') closed.current = marks.current[0].shut;
    sim.current.closedExits = [...closed.current];
    putSmoke(m === 'without' ? marks.current[0].smoke : start);
    if (m === 'with') marks.current = [{ at: 0, smoke: start, shut: closed.current }];
    setStage('fire');
    eyesOn.current = { since: 0, on: m === 'with' };
    if (m === 'with') later(700, () => { setSeenSmoke(true); s?.setMusic(false); void s?.say('smoke'); });
    later(m === 'without' ? 3400 : 3400, () => {
      setDark(true);
      eyesOn.current.on = false;
      s?.setMusic(false);
      if (m === 'without') { void s?.say('without'); return; }
      later(500, () => { void s?.say('here', clearSide(smokeRef.current)).then(() => s?.call(clearSide(smokeRef.current) ?? 'left')); });
    });
  };

  /** Smoke comes or goes in one place while people are running. */
  const toggleSmoke = (cell: number, also: number[] = []) => {
    const before = smokeRef.current;
    const next = before.includes(cell) ? before.filter((c) => c !== cell) : [...before, cell, ...also].slice(-12);
    if (!next.length) return;
    putSmoke(next);
    marks.current.push({ at: sim.current.time, smoke: next, shut: closed.current });
    const s = sound.current;
    const isDoor = DEFAULT_HALL.exits.some((e) => e.cell === cell);
    if (!isDoor || !next.includes(cell)) return;
    if (!anyClear(next)) void s?.say('none');
    else void s?.say('away', cell === GARDEN ? 'left' : 'right').then(() => s?.say('here', clearSide(smokeRef.current))).then(() => s?.call(clearSide(smokeRef.current) ?? 'left'));
  };
  /** Somebody shouts. The AI may only close a door, it never opens one. */
  const shout = (door: 'garden' | 'main') => {
    const text = SHOUTS[door]; const what = understand(text).heard; const s = sound.current;
    const name = door === 'garden' ? 'garden' : 'main';
    if (what === 'smoke') { if (!smokeRef.current.includes(exitCell(door))) toggleSmoke(exitCell(door)); }
    else if (what === 'shut' && !closed.current.includes(door)) {
      closed.current = [...closed.current, door];
      sim.current.closedExits = [...closed.current];
      marks.current.push({ at: sim.current.time, smoke: smokeRef.current, shut: closed.current });
      if (!anyClear(smokeRef.current)) void s?.say('none');
      else void s?.say('away', door === 'garden' ? 'left' : 'right').then(() => s?.say('here', clearSide(smokeRef.current)));
    } else return;
    setHeard({ text, does: `The AI in the box understands: ${what === 'shut' ? 'locked' : 'smoke'}. The ${name} door turns red.` });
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
        if (m && m.shut !== closed.current) { closed.current = m.shut; S.closedExits = [...m.shut]; }
      } else if (marks.current.length === 1 && S.time >= 12) {
        toggleRef.current(MAIN, [cellIndex(9, 2)]); // nobody touched anything: the fire spreads, so everyone sees a box change its mind
      }
    };
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.3, Math.max(0, (t - prev) / 1000));
      prev = t;
      const S = sim.current;
      // Fixed steps, so the same fire gives the same seconds on every computer
      debt = Math.min(0.5, debt + dt * PACE);
      while (debt >= 0.05 && S.allOutAt === null) {
        debt -= 0.05;
        followMarks(S);
        stepCrowd(S, 0.05, smokeRef.current);
      }
      if (t - shown > 120) {
        shown = t;
        setHud({ out: S.agents.filter((a) => a.exitedAt !== null).length, time: S.time });
      }
      if (S.allOutAt !== null) {
        const at = S.allOutAt;
        setHud({ out: COUNT, time: at });
        setTimes((p) => ({ ...p, [mode]: at }));
        setStage('done');
        void sound.current?.say('out');
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stage, mode]);

  const insideRef = useRef(inside);
  insideRef.current = party ? inside : sim.current.agents;
  const onTrack = useRef((pts: Seen) => {
    const cv = eyes.current; if (!cv) return;
    const e = eyesOn.current;
    if (!e.on) { cv.getContext('2d')!.clearRect(0, 0, 9999, 9999); return; }
    drawSeen(cv, pts, insideRef.current, e.since ? Math.min(1, (performance.now() - e.since) / 1400) : 1);
  });

  const boxes = mode === 'with';
  const stuck = stage === 'fire' && !anyClear(smoke);
  const btn = 'min-h-12 cursor-pointer rounded-xl px-5 text-base font-semibold sm:text-lg';
  const plain = `${btn} bg-black/60 hover:bg-black/80`;
  const caption = stuck
    ? 'No door is clear. Stay low. Follow the staff.'
    : stage === 'fire' && boxes && heard ? heard.does
    : stage === 'fire' && !boxes
      ? dark ? 'The same fire with no AI and no boxes. Most people run to the door they came in by.' : 'The same fire. Nobody has noticed the smoke, and the music plays on.'
      : stage === 'fire' && !dark
        ? seenSmoke ? 'The camera AI sees smoke. The music stops.' : 'A fire starts.'
        : stage === 'fire' && smoke.includes(MAIN) && !smoke.includes(GARDEN)
          ? 'Smoke at the main door. That box turns red and tells people to go back.'
          : stage === 'fire' ? 'No power, no network, no cameras. The AI in each box is still on.' : '';

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white">
      <LazyClub
        hall={DEFAULT_HALL}
        smoke={smoke}
        agents={calm ? inside : sim.current.agents}
        partyPhase={calm}
        talkingExits={boxes && dark}
        haloScreens
        lightGuide
        blackout={dark}
        cameras
        blockedDoor={crates ? 'garden' : null}
        closedExits={calm ? [] : closed.current}
        track={ids}
        onTrack={onTrack.current}
        shot={calm ? (portrait ? crates ? [-3.6, 9.5, 10.5, -7.4, 2.4, 0.6] : [0.5, 11, 14.5, 0, 0, 1.6] : stage === 'ready' ? [2.6, 4.4, 8.6, -0.2, 1, -2.4] : crates ? [-2.6, 6.6, 7.6, -6.6, 0, 0.6] : [0.6, 9.2, 12.6, 0.9, 0, 0.4]) : undefined}
        onCellClick={party && step === FILL.length - 1 ? (c) => ignite('with', [c]) : stage === 'fire' && boxes ? (c) => toggleSmoke(c) : undefined}
        niceCrowd
        className="h-full w-full !rounded-none"
      />
      <canvas ref={eyes} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent p-4 sm:p-6">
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

      {party && now && free && (
        <section aria-label="What the AI knows now" className="pointer-events-none absolute right-3 top-14 w-[min(21rem,calc(100vw-1.5rem))] rounded-2xl bg-black/80 p-4 sm:right-6 sm:top-6 sm:p-5">
          <p className="flex items-baseline justify-between gap-3"><span className="text-base text-slate-200">{FILL[step][0]}, inside now</span><b className="font-display text-4xl tabular-nums sm:text-5xl">{inside.length}</b></p>
          <ul className="mt-2 grid grid-cols-2 gap-x-5 text-sm sm:grid-cols-1 sm:text-base">
            {AREAS.map((a) => <li key={a} className="flex justify-between gap-3"><span className="flex items-center gap-2"><i aria-hidden className="size-2.5 rounded-full" style={{ background: areaColor(a) }} />{a}</span><b className="tabular-nums">{areas[a]}</b></li>)}
          </ul>
          <div className="mt-3 border-t border-white/20 pt-3">
            <p className="text-sm text-slate-200 sm:text-base">If a fire starts now, this many trap people</p>
            <p className="font-display text-3xl font-bold tabular-nums sm:text-4xl"><span className={crates ? 'text-[#ff8a6b]' : ''}>{now.traps}</span><span className="text-base font-medium text-slate-300"> of {BANK} fires</span></p>
          </div>
        </section>
      )}

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 bg-gradient-to-t from-black via-black/75 to-transparent px-4 pb-5 pt-16 text-center sm:pb-7">
        {stage === 'ready' && (
          <>
            <h1 className="font-display text-4xl font-bold sm:text-6xl">One night with the AI awake</h1>
            <button type="button" onClick={begin} className={`${btn} min-h-14 bg-[#39ff88] px-8 text-[#04230f]`}>Open the club</button>
          </>
        )}
        {party && (
          <>
            <p role="status" className="font-display max-w-4xl text-xl font-bold sm:text-3xl" style={{ textWrap: 'balance' }}>
              {crates ? <><span className="text-[#ff8a6b]">The garden door is blocked.</span> Clear it, and {now!.traps} becomes {free!.traps}.</>
                : everBlocked ? 'The door is clear again.' : step < FILL.length - 1 ? 'The cameras count people. No faces, no names.' : 'The club is full.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {crates && <button type="button" onClick={() => setCrates(false)} className={`${btn} min-h-14 bg-[#39ff88] px-8 text-[#04230f]`}>Clear the door</button>}
              {step === FILL.length - 1 && <button type="button" onClick={() => ignite('with')} className={`${btn} min-h-14 bg-[#ff5a2b] px-8 text-[#250700]`}>Start a fire</button>}
            </div>
          </>
        )}
        {stage === 'fire' && (
          <>
            <p role="status" className="font-display max-w-4xl text-xl font-bold sm:text-3xl" style={{ textWrap: 'balance' }}>{caption}</p>
            {boxes && dark && (['garden', 'main'] as const).some((d) => !closed.current.includes(d) && !smoke.includes(exitCell(d))) && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span className="text-base text-slate-200">Shout to a box:</span>
                {(['garden', 'main'] as const).map((d) => !closed.current.includes(d) && !smoke.includes(exitCell(d)) && (
                  <button key={d} type="button" onClick={() => shout(d)} className={`${btn} bg-white text-black hover:bg-slate-200`}>{SHOUTS[d]}</button>
                ))}
              </div>
            )}
          </>
        )}
        {stage === 'done' && (
          <>
            <div className="flex flex-wrap justify-center gap-x-14 gap-y-2" role="status">
              {times.with !== undefined && (
                <p><span className="font-display block text-6xl font-bold text-[#5dff9d] sm:text-8xl">{Math.round(times.with)} s</span><span className="text-lg font-semibold">with SoundHalo</span></p>
              )}
              {times.without !== undefined && (
                <p><span className="font-display block text-6xl font-bold text-[#ffb27a] sm:text-8xl">{Math.round(times.without)} s</span><span className="text-lg font-semibold">without</span></p>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {times.without === undefined && <button type="button" onClick={() => ignite('without')} className={`${btn} bg-[#39ff88] text-[#04230f]`}>Same fire without SoundHalo</button>}
              <button type="button" onClick={begin} className={plain}>Start again</button>
              <a href="/?eyes" className={`${plain} grid place-items-center`}>Try the camera AI</a>
              <a href="/?box" className={`${plain} grid place-items-center`}>Shout at a door box</a>
            </div>
          </>
        )}
        <p className="max-w-3xl text-sm text-slate-300">
          {calm ? 'Simulated people. The camera marks here come from the simulation.' : 'Simulated people. We assume 7 in 10 follow the boxes, still to be tested with a real crowd.'}
        </p>
      </div>
    </main>
  );
}
