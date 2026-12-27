import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { burn, clubOf, DEMO, makeRng, randomFire, STAIRS, trapClub, type Fire, type Frame } from '../shared/burn';
import { trapAt } from '../shared/hunt';
import { applyRepairs, duel, repairText, type Move, type Repair } from '../shared/repair';
import { BANK, burnNow, crowdFrom, fireBank } from '../shared/tonight';
import { DEFAULT_HALL } from '../shared/hall';
import { createCrowdSimulation, snapshotCrowd, stepCrowd, type CrowdSimulation } from '../shared/crowd';
import { LazyClub } from '../twin/LazyClub';
import { BUDGET, drawPlan, drawTile, ROUNDS, S, SEED } from './Burn';
import { AREAS, areaColor, countAreas, drawSeen, type Seen } from './cameraView';
import { COUNT, FILL, TONIGHT } from './HaloDemo';

/** The film. The search, the repairs, the crowd and every number on screen are computed while it plays. */
export const LINES: { id: string; at: number; end: number; text: string; box?: 'here' | 'away' | 'warn' }[] = [
  { id: 'goa', at: 2.4, end: 11.8, text: 'In December 2025, a nightclub fire in Goa killed 25 people. Some ran down to a kitchen that had no way out.' },
  { id: 'idea', at: 12.2, end: 18.1, text: 'SoundHalo is AI that looks for the trap before the fire does. All day, and all night.' },
  { id: 'one', at: 18.5, end: 26.4, text: 'Before opening, one AI attacks the club’s plan. It burns 1,000 fires and learns which ones trap people.' },
  { id: 'two', at: 26.8, end: 33.2, text: 'A second AI picks the best repair. Then the first one attacks again, and finds new ways in.' },
  { id: 'three', at: 35.4, end: 43.2, text: 'After three rounds, we test new fires that neither has seen. 117 traps become 11.' },
  { id: 'eyes', at: 43.8, end: 50.8, text: 'Now the club opens. It already has cameras. Our AI counts the crowd through them. No faces, no names.' },
  { id: 'now', at: 51.2, end: 56.3, text: 'And again and again, it asks one question. What if a fire starts right now?' },
  { id: 'blocked', at: 57, end: 60.3, text: 'Manager. The garden door is blocked. Please clear it now.', box: 'warn' },
  { id: 'clear', at: 60.7, end: 64.8, text: 'Someone stacked boxes at the garden door. They are moved in a minute.' },
  { id: 'fire', at: 65.6, end: 69.7, text: 'Then a real fire. The cameras see smoke, and the music stops.' },
  { id: 'dark', at: 70.4, end: 73.4, text: 'The power dies. Now the cameras are blind.' },
  { id: 'here', at: 73.8, end: 76.7, text: 'Fire. The way out is here. Come to my voice.', box: 'here' },
  { id: 'box', at: 76.95, end: 82.2, text: 'But every door has a battery box with an AI inside. No internet, no mains.' },
  { id: 'shout', at: 82.4, end: 84.3, text: '“There is smoke at the main door!”', box: 'warn' },
  { id: 'turn', at: 84.3, end: 86.7, text: 'It understands, and it changes its mind.' },
  { id: 'away', at: 86.8, end: 90.1, text: 'Not this way. There is no way out here. Turn back.', box: 'away' },
  { id: 'nums', at: 90.6, end: 98.1, text: '' },
  { id: 'end', at: 98.7, end: 103, text: '' },
];
const PLAN = 2.9;
const INTRO = 12;
const WALL = 18.3;
const EXAM = 35.3;
const AFTER = 39.6;
const OPEN = 43.5;
const BLOCK = 56.4;
const CLEAR = 62.4;
const FIRE = 65.8;
const SEEN = 67.6;
const DARK = 70;
const END = 98.4;
const STOP = 103;
const rate = (t: number) => (t < 82.4 ? 12 / (82.4 - FIRE) : 2.15);
const TRAP: Fire = { start: STAIRS + 10, pace: 5, lean: 2, locked: 'garden', cut: 0, dead: null };

// [second, camera x y z, look x y z, fov]. Two rows with nearly the same second make a cut.
const SHOTS: number[][] = [
  [0, 3.4, 3.4, 8.2, -0.4, 1.2, -2.2, 42], [PLAN, 2.2, 2.8, 6.9, -0.2, 1.3, -2.6, 42],
  [INTRO, 5.4, 6.4, 11.4, 0, 0.6, -1.0, 44], [WALL, 1.8, 5.2, 9.8, -0.4, 0.8, -1.6, 44],
  [OPEN, 1.2, 7.4, 11.6, 0.6, 0.2, -0.4, 44], [51, -0.6, 9.4, 12.8, 0.6, 0, -0.2, 42], [BLOCK, -0.8, 9.6, 12.8, 0.4, 0, 0, 42],
  [BLOCK + 0.01, -2.6, 6.2, 7.0, -6.8, 0.2, 0.4, 44], [CLEAR + 1.4, -3.2, 5.6, 6.2, -7.4, 0.3, 0.2, 44], [64.9, -3.2, 5.6, 6.2, -7.4, 0.3, 0.2, 44],
  [64.91, 3.0, 4.6, 8.6, 1.6, 0.8, -3.0, 44], [DARK, 0.8, 8.8, 12.2, 0.6, 0, -0.6, 44], [76.9, 0.4, 10.2, 12.4, 0, 0, 0, 42],
  [76.91, -1.4, 3.4, 3.4, -8.6, 0.8, -0.2, 50], [82.3, -2.8, 3.6, 3.8, -8.8, 0.8, 0.2, 50],
  [82.31, 1.4, 5.0, 7.0, 8.2, 0.5, -0.2, 48], [90.3, 0.4, 7.0, 9.4, 5.6, 0.2, 0.2, 48],
  [90.31, 0.2, 11.8, 12.8, 0, 0, 0.2, 42], [END, -0.4, 12.0, 12.8, 0, 0, 0.2, 42],
  [END + 0.01, 3.0, 3.6, 8.8, 1.6, 1.6, -2.4, 44], [STOP, 1.8, 3.0, 7.6, 1.0, 1.7, -2.6, 44],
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
const PER = 40;
const T = 4;
/** Which attack the wall shows at second t, and how many of its fires. */
const ATTACKS: [number, number][] = [[18.7, 26], [28.6, 31.6], [32.4, 33.6], [34.0, 35.1]];

const attackAt = (t: number) => ATTACKS.filter(([a]) => t >= a).length - 1;

function Wall({ t }: { t: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const make = () => ({ gen: duel(DEMO, SEED, ROUNDS, BUDGET) as Generator<Move, Repair[]>, round: -1, count: 0, hits: 0, repairs: [] as { text: string; r: Repair }[], plan: DEMO, drawn: '', last: 0 });
  const run = useRef(make());
  const [show, setShow] = useState({ count: 0, hits: 0, texts: [] as string[] });
  const examDone = t >= EXAM;
  useEffect(() => {
    const ctx = cv.current!.getContext('2d')!;
    let R = run.current;
    if (t < R.last - 0.5) { run.current = make(); R = run.current; ctx.clearRect(0, 0, 9999, 9999); }
    R.last = t;
    const r = attackAt(t);
    const want = r < 0 ? 0 : Math.round(BUDGET * Math.min(1, (t - ATTACKS[r][0]) / (ATTACKS[r][1] - ATTACKS[r][0])));
    // The repair is found a little before the next attack begins, so its name can be read
    const readRepair = t >= 26.9 && r === 0;
    const go = () => {
      const n = R.gen.next(); if (n.done) return false;
      const m = n.value;
      if (m.do === 'attack') {
        if (m.round !== R.round) { R.round = m.round; R.count = 0; R.hits = 0; ctx.clearRect(0, 0, 9999, 9999); }
        const c = clubOf(R.plan);
        if (m.tried.result.trapped >= trapAt(c)) R.hits++;
        drawTile(ctx, R.count++, PER, T, c, m.tried.fire, m.tried.result.trapped);
      } else if (m.do === 'repair') { R.repairs.push({ text: repairText(m.repair, R.plan), r: m.repair }); R.plan = m.plan; }
      return true;
    };
    while (r >= 0 && (R.round < r || (R.round === r && R.count < want))) if (!go()) break;
    while (readRepair && R.repairs.length < 1) if (!go()) break;
    if (examDone) {
      const mode = t >= AFTER ? 'after' : 'before';
      if (R.drawn !== mode) {
        const c = clubOf(mode === 'after' ? applyRepairs(DEMO, R.repairs.map((x) => x.r)) : DEMO); const rng = makeRng(987654);
        ctx.clearRect(0, 0, 9999, 9999); let hits = 0;
        for (let i = 0; i < 1000; i++) { const f = randomFire(rng, c); const k = burn(c, f, 'boxes').trapped; if (k >= trapAt(c)) hits++; drawTile(ctx, i, PER, T, c, f, k); }
        R.hits = hits; R.count = 1000; R.drawn = mode;
      }
    }
    setShow((o) => (o.count === R.count && o.hits === R.hits && o.texts.length === R.repairs.length ? o : { count: R.count, hits: R.hits, texts: R.repairs.map((x) => x.text) }));
  }, [t, examDone]);
  const good = t >= AFTER;
  return (
    <div className="absolute inset-0 flex items-start justify-between gap-[3cqw] bg-[#0f1210] px-[4.5cqw] pt-[6cqh]">
      <canvas ref={cv} width={43 * PER - 3} height={43 * 25 - 3} className="w-[60cqw] rounded-[0.8cqw]" />
      <div className="w-[28cqw]">
        <p className="text-[1.7cqw] text-slate-300">{examDone ? (good ? 'New fires, after the repairs' : 'New fires, before the repairs') : `Attack ${Math.max(1, attackAt(t) + 1)}, fires tried`}</p>
        <p className="font-display text-[4.6cqw] font-bold leading-none tabular-nums">{show.count.toLocaleString('en-IN')}</p>
        <p className="mt-[3.5cqh] text-[1.7cqw] text-slate-300">Fires that trap people</p>
        <p className={`font-display text-[9cqw] font-bold leading-none tabular-nums ${good ? 'text-[#5dff9d]' : 'text-[#ff8a6b]'}`}>{show.hits}</p>
        <ul className="mt-[3cqh] space-y-[1.2cqh] text-[1.6cqw] font-semibold leading-snug">
          {show.texts.map((x) => <li key={x} className="border-l-[0.3cqw] border-[#39ff88] pl-[1cqw]">{x}</li>)}
        </ul>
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
      if (to < PLAN || (to >= INTRO && to < WALL) || to >= OPEN) w.__clubFrame?.();
    };
  }, [film]);

  const party = t < FIRE || t >= END;
  const calm = useMemo(() => make().agents, []);
  const ids = useMemo(() => calm.map((a) => a.id), [calm]);
  const snap = snapshotCrowd(sim.current);
  const step = t < OPEN ? 4 : Math.min(4, Math.floor((t - OPEN) / 1.35));
  const inside = useMemo(() => calm.slice(0, FILL[step][1]), [calm, step]);
  const crates = t >= BLOCK && t < CLEAR;
  const bank = useMemo(() => fireBank(TONIGHT), []);
  const risk = useMemo(() => burnNow({ ...TONIGHT, crowd: crowdFrom(inside, TONIGHT) }, crates ? 'garden' : null, bank), [inside, crates, bank]);
  const people = party ? inside : snap.agents;
  const areas = countAreas(inside);
  const eyes = useRef<HTMLCanvasElement>(null);
  const seen = useRef<{ on: boolean; up: number; list: typeof people }>({ on: false, up: 1, list: people });
  seen.current = { on: (t >= INTRO + 1.6 && t < WALL) || (t >= OPEN + 0.8 && t < DARK), up: t < OPEN ? Math.min(1, (t - INTRO - 1.6) / 1.6) : 1, list: people };
  const onTrack = useRef((pts: Seen) => {
    const cv = eyes.current; if (!cv) return;
    if (seen.current.on) drawSeen(cv, pts, seen.current.list, seen.current.up); else cv.getContext('2d')!.clearRect(0, 0, 9999, 9999);
  });
  const line = LINES.find((l) => t >= l.at && t < l.end);
  const nums = t >= 90.6 && t < END;
  const panel = t >= OPEN + 0.8 && t < FIRE;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0d0c] text-white" style={{ containerType: 'size' }}>
      <LazyClub
        hall={DEFAULT_HALL} smoke={party ? [] : snap.smoke} agents={people} partyPhase={party} cameras blockedDoor={crates ? 'garden' : null}
        talkingExits={!party && t >= DARK} blackout={!party && t >= DARK} haloScreens lightGuide shot={shotAt(t)} fullCrowd={film}
        track={ids} onTrack={onTrack.current}
        className="h-full w-full !rounded-none"
      />
      <canvas ref={eyes} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      {t >= PLAN && t < INTRO && <Trap t={t} />}
      {t >= WALL && t < OPEN && <Wall t={t} />}

      {panel && (
        <div className="absolute right-[2.5cqw] top-[4cqh] w-[27cqw] rounded-[1.2cqw] bg-black/80 p-[1.6cqw]">
          <p className="flex items-baseline justify-between"><span className="text-[1.5cqw] text-slate-200">{FILL[step][0]}, inside now</span><b className="font-display text-[4cqw] leading-none tabular-nums">{inside.length}</b></p>
          <ul className="mt-[1cqh] text-[1.4cqw]">
            {AREAS.map((a) => <li key={a} className="flex justify-between"><span className="flex items-center gap-[0.7cqw]"><i className="size-[0.9cqw] rounded-full" style={{ background: areaColor(a) }} />{a}</span><b className="tabular-nums">{areas[a]}</b></li>)}
          </ul>
          {t >= 51.2 && (
            <div className="mt-[1.6cqh] border-t border-white/20 pt-[1.4cqh]">
              <p className="text-[1.4cqw] text-slate-200">If a fire starts now, this many trap people</p>
              <p className="font-display text-[4.6cqw] font-bold leading-none tabular-nums"><span className={crates ? 'text-[#ff8a6b]' : t >= CLEAR ? 'text-[#5dff9d]' : ''}>{risk.traps}</span><span className="text-[1.6cqw] font-medium text-slate-300"> of {BANK} fires</span></p>
            </div>
          )}
        </div>
      )}
      {!party && t >= SEEN && t < DARK && <p className="absolute left-[3cqw] top-[5cqh] rounded-[1cqw] bg-[#b3140c] px-[2cqw] py-[1cqw] font-display text-[2.6cqw] font-bold">Smoke near the stage</p>}

      {nums && (
        <div className="absolute inset-x-0 top-0 flex justify-center gap-[9cqw] bg-gradient-to-b from-black via-black/85 to-transparent pb-[9cqh] pt-[4cqh] text-center">
          <div><div className="font-display text-[6cqw] font-bold leading-none text-[#5dff9d]">43 s</div><div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">if 7 in 10 follow the boxes</div></div>
          <div><div className="font-display text-[6cqw] font-bold leading-none text-[#ffb27a]">70 s</div><div className="mt-[1cqh] text-[max(14px,1.7cqw)] font-semibold">without SoundHalo</div></div>
        </div>
      )}
      {(nums || line?.text) && (
        <div className="absolute inset-x-0 bottom-[4.5cqh] flex justify-center px-[6cqw]">
          <p className={`font-display rounded-[1.4cqw] px-[2.2cqw] py-[1.1cqw] text-center font-bold leading-snug ${nums ? 'bg-black/80 text-[max(13px,1.6cqw)]' : 'text-[max(17px,2.25cqw)]'} ${line?.box === 'here' ? 'bg-[#0b7a3a]' : line?.box === 'away' || line?.box === 'warn' ? 'bg-[#b3140c]' : 'bg-black/80'}`} style={{ textWrap: 'balance' }}>
            {nums ? 'Time until the last of 140 people is out. One simulated crowd, invented people.' : line!.text}
          </p>
        </div>
      )}
      {(t >= OPEN && t < FIRE && !crates) && <p className="absolute left-[2.5cqw] top-[4cqh] text-[1.3cqw] text-white/80">Simulated people and camera marks</p>}

      {t >= END && (
        <div className="absolute inset-y-0 right-0 flex w-[62cqw] flex-col justify-center bg-gradient-to-l from-black via-black/90 to-transparent pl-[12cqw] pr-[3cqw]">
          <p className="font-display text-[6cqw] font-bold leading-[0.98]">Find the trap before the fire does.</p>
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
