import { useEffect, useMemo, useRef, useState } from 'react';
import { burn, clubOf, COLS, headcount, makeRng, randomFire, ROWS, smokeOrder, type Club, type Fire, type Frame, type Plan, type Square } from '../shared/burn';
import { checkBoxes, FIRST, trapAt } from '../shared/hunt';
import { applyRepairs, duel, repairText, type Move, type Repair } from '../shared/repair';
import { outside, paint, planProblem, PLANS } from '../shared/plans';
import { shrinkToJpegBase64 } from '../lib/image';

/**
 * Before the doors open: one AI hunts for fires that trap people, another AI repairs the club,
 * and then the first one attacks again. Every tile on the wall is one real run of the model.
 */
export const BUDGET = 1000;
export const ROUNDS = 3;
export const SEED = 77;
const EXAM = 1000;

const tint = (k0: number) => {
  const k = Math.min(1, Math.max(0, k0));
  return k <= 0.05 ? '#1d2a24' : `rgb(${Math.round(70 + 185 * k)},${Math.round(52 + 60 * Math.max(0, k - 0.55))},${Math.round(40 - 20 * k)})`;
};
export function drawTile(ctx: CanvasRenderingContext2D, i: number, per: number, s: number, club: Club, fire: Fire, trapped: number) {
  const size = s * COLS + 3; const at = trapAt(club);
  const x0 = (i % per) * size; const y0 = Math.floor(i / per) * size;
  ctx.fillStyle = tint((trapped - at * 0.42) / (at * 1.42));
  ctx.fillRect(x0, y0, s * COLS, s * ROWS);
  ctx.fillStyle = trapped >= at ? '#ffd9a0' : '#5c7a69';
  const order = smokeOrder(fire, club);
  const n = Math.min(order.length, 1 + Math.floor(24 / fire.pace));
  for (let k = 0; k < n; k++) ctx.fillRect(x0 + (order[k] % COLS) * s, y0 + Math.floor(order[k] / COLS) * s, s, s);
}

export const S = 72;
const FLOOR: Record<string, string> = { S: '#3b2f4d', B: '#4a3527', K: '#2a2f3a', T: '#46506a', '.': '#1f2a25' };
const NAMES: [string, string][] = [['S', 'Stage'], ['B', 'Bar'], ['K', 'Kitchen'], ['T', 'Stairs']];
export function drawPlan(ctx: CanvasRenderingContext2D, club: Club, fire: Fire | null, fr: Frame | undefined, isNew: string[] = []) {
  ctx.clearRect(0, 0, S * COLS, S * ROWS);
  const sq = club.plan.squares;
  [...sq].forEach((q, i) => {
    if (q === '#') return;
    ctx.fillStyle = FLOOR[q];
    ctx.fillRect((i % COLS) * S + 1, Math.floor(i / COLS) * S + 1, S - 2, S - 2);
  });
  if (fr) for (const c of fr.smoke) {
    ctx.fillStyle = c === fr.smoke[0] ? '#ff5a2b' : '#7d8782';
    ctx.fillRect((c % COLS) * S + 1, Math.floor(c / COLS) * S + 1, S - 2, S - 2);
  }
  const dot = (c: number, k: number) => {
    const a = c * 12.9898 + k * 78.233; const u = Math.abs(Math.sin(a) * 43758.5) % 1; const v = Math.abs(Math.sin(a * 1.7) * 24634.6) % 1;
    ctx.beginPath(); ctx.arc((c % COLS) * S + 10 + u * (S - 20), Math.floor(c / COLS) * S + 10 + v * (S - 20), 6, 0, 7); ctx.fill();
  };
  ctx.fillStyle = '#f4f1e8';
  if (fr) fr.people.forEach((p, c) => { for (let k = 0; k < Math.round(p); k++) dot(c, k); });
  for (const e of club.exits) {
    const x = (e.cell % COLS) * S; const y = Math.floor(e.cell / COLS) * S;
    ctx.fillStyle = fire?.locked === e.id || fr?.smoke.includes(e.cell) ? '#ff4a3d' : '#39ff88';
    const t = isNew.includes(e.id) ? 20 : 9;
    if (e.side === 'east') ctx.fillRect(x + S - t, y + 5, t, S - 10);
    if (e.side === 'west') ctx.fillRect(x, y + 5, t, S - 10);
    if (e.side === 'south') ctx.fillRect(x + 5, y + S - t, S - 10, t);
    if (e.side === 'north') ctx.fillRect(x + 5, y, S - 10, t);
  }
  ctx.font = '600 21px "Red Hat Text", system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [q, name] of NAMES) {
    const c = [...sq].flatMap((v, i) => (v === q ? [i] : [])); if (!c.length) continue;
    const x = c.reduce((a, i) => a + (i % COLS), 0) / c.length + 0.5; const y = c.reduce((a, i) => a + Math.floor(i / COLS), 0) / c.length + 0.5;
    const w = ctx.measureText(name).width + 14;
    ctx.fillStyle = 'rgba(10,13,12,0.72)'; ctx.fillRect(x * S - w / 2, y * S - 15, w, 30);
    ctx.fillStyle = '#e6eaf2'; ctx.fillText(name, x * S, y * S);
  }
}

function PlanView({ club, fire, onPick, label, isNew }: { club: Club; fire: Fire | null; onPick?: (cell: number) => void; label: string; isNew?: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [clock, setClock] = useState({ t: 0, trapped: 0, out: 0 });
  const frames = useMemo(() => {
    const f: Frame[] = [];
    if (fire) burn(club, fire, 'boxes', (_, fr) => f.push(fr));
    return f;
  }, [club, fire]);
  const key = (isNew ?? []).join();
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0; let last = -1; const t0 = performance.now();
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const n = frames.length;
      const t = !n ? 0 : still ? n - 1 : Math.min(n - 1, Math.max(0, Math.floor((now - t0) / 95)));
      if (t === last) return;
      last = t;
      const fr = frames[t];
      drawPlan(ctx, club, fire, fr, key ? key.split(',') : []);
      setClock(fr ? { t: t + 1, trapped: Math.round(headcount(club.plan) - fr.out), out: Math.round(fr.out) } : { t: 0, trapped: 0, out: 0 });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frames, club, fire, key]);
  return (
    <figure>
      <canvas
        ref={ref} width={S * COLS} height={S * ROWS} role="img" aria-label={`Floor plan. ${label}`}
        onClick={onPick ? (e) => {
          const b = e.currentTarget.getBoundingClientRect();
          onPick(Math.min(ROWS - 1, Math.floor(((e.clientY - b.top) / b.height) * ROWS)) * COLS + Math.min(COLS - 1, Math.floor(((e.clientX - b.left) / b.width) * COLS)));
        } : undefined}
        className={`w-full rounded-xl bg-[#0b0d0c] ${onPick ? 'cursor-crosshair' : ''}`}
      />
      <figcaption className="mt-3 flex flex-wrap justify-between gap-x-6 text-base text-slate-300">
        <span>{label}</span>
        {fire && <span className="tabular-nums"><b className="text-white">{clock.t} s</b> · {clock.out} out · <b className={clock.trapped ? 'text-[#ff8a6b]' : 'text-white'}>{clock.trapped} still inside</b></span>}
      </figcaption>
    </figure>
  );
}

const TOOLS: [Square | 'door', string][] = [['.', 'Floor'], ['#', 'Wall'], ['door', 'Exit'], ['S', 'Stage'], ['B', 'Bar'], ['K', 'Kitchen'], ['T', 'Stairs']];
type Stage = 'plan' | 'fight' | 'done';
interface Round { found: number; at: number; random: number; repair: string | null; plan: Plan }
interface Shown { fire: Fire; trapped: number }

export function Burn() {
  const wall = useRef<HTMLCanvasElement>(null);
  const [plan, setPlan] = useState<Plan>(PLANS[0].plan);
  const [picked, setPicked] = useState('kitchen');
  const [tool, setTool] = useState<Square | 'door'>('door');
  const [editing, setEditing] = useState(false);
  const [reading, setReading] = useState<'' | 'busy' | string>('');
  const [stage, setStage] = useState<Stage>('plan');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [now, setNow] = useState<{ do: 'attack' | 'think' | 'repair'; round: number; count: number; hits: number }>({ do: 'attack', round: 0, count: 0, hits: 0 });
  const [repairs, setRepairs] = useState<Repair[]>([]);
  const [after, setAfter] = useState(true);
  const [show, setShow] = useState<{ fire: Fire; label: string } | null>(null);
  const shown = useRef<{ club: Club; tiles: Shown[] }>({ club: clubOf(plan), tiles: [] });
  const hurry = useRef(false);
  const per = useMemo(() => (innerWidth < 700 ? 25 : 40), []);
  const s = per === 25 ? 1 : 2;
  const problem = planProblem(plan);

  const repaired = useMemo(() => applyRepairs(plan, repairs), [plan, repairs]);
  const viewPlan = stage === 'done' && !after ? plan : repaired;
  const club = useMemo(() => clubOf(viewPlan), [viewPlan]);
  const people = headcount(plan); const limit = Math.ceil(trapAt(club));
  const isNew = viewPlan.doors.filter((d) => !plan.doors.some((o) => o.id === d.id)).map((d) => d.id);

  const clear = () => wall.current?.getContext('2d')!.clearRect(0, 0, 9999, 9999);
  const start = () => {
    hurry.current = false;
    setRepairs([]); setRounds([]); setShow(null); setAfter(true); setEditing(false);
    setNow({ do: 'attack', round: 0, count: 0, hits: 0 });
    setStage('fight');
  };

  useEffect(() => {
    if (stage !== 'fight') return;
    clear();
    const g = duel(plan, SEED, ROUNDS, BUDGET);
    let raf = 0; let round = -1; let c = clubOf(plan); let at = trapAt(c); let hits = 0; let count = 0; let random = 0; let current = plan;
    let since = performance.now(); let hold = 0; let last: Move['do'] = 'attack'; const fixes: Repair[] = []; const done: Round[] = [];
    let worst: { fire: Fire; trapped: number } | null = null;
    const step = () => {
      raf = requestAnimationFrame(step);
      const t0 = performance.now();
      if (t0 < hold && !hurry.current) return;
      const pace = round <= 0 ? 0.15 : 0.32; // fires per millisecond: the first attack is slow enough to watch
      while (performance.now() - t0 < 40) {
        if (last === 'attack' && round >= 0 && !hurry.current && count >= (t0 - since) * pace && count < BUDGET) break;
        const n = g.next();
        if (n.done) { cancelAnimationFrame(raf); finish(); return; }
        const m = n.value;
        if (m.do === 'attack') {
          if (m.round !== round) {
            round = m.round; hits = 0; count = 0; random = 0; worst = null; since = performance.now(); current = applyRepairs(plan, fixes); c = clubOf(current); at = trapAt(c);
            shown.current = { club: c, tiles: [] }; clear();
          }
          const k = m.tried.result.trapped;
          const ctx = wall.current!.getContext('2d')!;
          drawTile(ctx, shown.current.tiles.push({ fire: m.tried.fire, trapped: k }) - 1, per, s, c, m.tried.fire, k);
          count++; if (k >= at) { hits++; if (count <= FIRST) random++; }
          if (!worst || k > worst.trapped) worst = { fire: m.tried.fire, trapped: k };
          if (count === BUDGET) {
            done.push({ found: hits, at, random, repair: null, plan: current }); setRounds([...done]);
            setShow({ fire: worst.fire, label: round === 0 ? 'The worst fire it found' : 'It found a new way' });
            setNow({ do: 'attack', round, count, hits }); hold = performance.now() + 1500; last = 'attack';
            break;
          }
        } else if (m.do === 'think') { last = 'think'; setNow({ do: 'think', round, count: m.tried, hits }); break; }
        else {
          fixes.push(m.repair); done[done.length - 1] = { ...done[done.length - 1], repair: repairText(m.repair, current) };
          setRounds([...done]); setRepairs([...fixes]); setShow(null);
          setNow({ do: 'repair', round, count, hits }); hold = performance.now() + 2200; last = 'attack'; round = -2;
          break;
        }
      }
      if (last === 'attack' && round >= 0) setNow({ do: 'attack', round, count, hits });
    };
    const finish = () => { setAfter(true); setStage('done'); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [stage, plan, per, s]);

  // The exam: new fires that neither AI has seen, before and after the repairs. The new doors can be locked or broken too.
  const test = useMemo(() => {
    if (stage !== 'done') return null;
    const run = (p: Plan) => {
      const c = clubOf(p); const rng = makeRng(987654);
      const tiles = Array.from({ length: EXAM }, () => { const fire = randomFire(rng, c); return { fire, trapped: burn(c, fire, 'boxes').trapped }; });
      return { club: c, tiles, traps: tiles.filter((t) => t.trapped >= trapAt(c)).length };
    };
    const last = run(repaired);
    return { before: run(plan), after: last, boxes: checkBoxes(last.club, last.tiles.map((t) => t.fire), 30).filter((b) => b.addSensor).sort((a, b) => a.sure - b.sure)[0] };
  }, [stage, plan, repaired]);
  useEffect(() => {
    if (!test) return;
    const t = after ? test.after : test.before; const ctx = wall.current!.getContext('2d')!;
    ctx.clearRect(0, 0, 9999, 9999);
    t.tiles.forEach((x, i) => drawTile(ctx, i, per, s, t.club, x.fire, x.trapped));
    shown.current = t;
    setShow(null);
  }, [test, after, per, s]);

  const readPlan = async (f: File) => {
    setReading('busy');
    try {
      const r = await fetch('/api/club/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageBase64: await shrinkToJpegBase64(f, 1400) }) });
      const a = (await r.json()) as { error?: string; plan?: Plan | null; problem?: string };
      if (!r.ok || !a.plan) throw new Error(a.error || a.problem);
      setPlan(a.plan); setPicked('photo'); setEditing(true); setReading('Gemini read it. Check every wall and every exit, then correct it below.');
    } catch (e) { setReading(e instanceof Error && e.message ? e.message : 'The plan could not be read. Draw it on the grid.'); setEditing(true); }
  };

  const total = `${BUDGET.toLocaleString('en-IN')}`;
  const btn = 'min-h-14 cursor-pointer rounded-xl px-7 text-lg font-semibold';
  const W = (s * COLS + 3) * per - 3; const H = (s * ROWS + 3) * Math.ceil(BUDGET / per) - 3;
  const title = stage === 'plan' ? 'Two AIs fight over your club'
    : stage === 'fight' ? (now.do === 'attack' ? (now.round === 0 ? 'The attacker looks for traps' : `Attack again: ${now.hits} new ways in`) : now.do === 'think' ? 'The defender tries every repair' : 'Repaired. Now attack it again.')
      : test && test.after.traps < test.before.traps ? `${test.before.traps} traps became ${test.after.traps}` : 'The repairs did not help enough';
  const sub = stage === 'plan' ? `One AI searches for fires that trap people. The other picks one repair. Then the first one attacks the repaired club, ${total} fires each time.`
    : stage === 'fight' ? (now.do === 'attack' ? (now.count <= FIRST ? 'First it tries fires at random, to learn this club.' : 'Now it chooses. It goes where it expects people to be trapped, so the wall turns red.')
      : now.do === 'think' ? `${now.count.toLocaleString('en-IN')} more fires burned to compare repairs.` : `${rounds.at(-1)?.repair}.`)
      : `In a last test of ${EXAM.toLocaleString('en-IN')} random fires that neither AI had seen, before and after ${repairs.length} repairs. The new doors can fail too.`;

  return (
    <main className="min-h-screen bg-[#0f1210] text-slate-100">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-5 sm:px-8">
        <a href="/" className="font-display text-xl font-bold hover:underline">SoundHalo</a>
        <a href="/?halo-demo" className="grid min-h-11 place-items-center text-base font-medium hover:underline">The night in 3D</a>
      </header>
      <div className="mx-auto max-w-[1240px] px-5 pb-20 sm:px-8">
        <h1 className="font-display max-w-5xl text-4xl font-bold leading-[1.05] sm:text-6xl">{title}</h1>
        <p className="mt-4 max-w-3xl text-lg text-slate-300 sm:min-h-14 sm:text-xl">{sub}</p>

        {stage === 'plan' && (
          <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <h2 className="text-xl font-bold">Choose a club</h2>
              <div className="mt-3 divide-y divide-white/15 border-y border-white/15" role="radiogroup" aria-label="Club">
                {PLANS.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={picked === p.id} onClick={() => { setPlan(p.plan); setPicked(p.id); setReading(''); }} className="flex min-h-14 w-full cursor-pointer items-center gap-4 text-left text-lg hover:bg-white/5">
                    <span aria-hidden className={`size-5 shrink-0 rounded-full border-2 ${picked === p.id ? 'border-[#39ff88] bg-[#39ff88]' : 'border-slate-400'}`} />{p.name}
                  </button>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="button" aria-pressed={editing} onClick={() => setEditing((e) => !e)} className="min-h-12 cursor-pointer rounded-xl bg-white/12 px-5 text-base font-semibold hover:bg-white/20">{editing ? 'Close the editor' : 'Draw your own club'}</button>
                <label className="grid min-h-12 cursor-pointer place-items-center rounded-xl bg-white/12 px-5 text-base font-semibold focus-within:outline-2 hover:bg-white/20">
                  {reading === 'busy' ? 'Gemini is reading it' : 'Read a photo of a plan'}
                  <input type="file" accept="image/*" disabled={reading === 'busy'} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readPlan(f); }} />
                </label>
              </div>
              {reading && reading !== 'busy' && <p role="status" className="mt-4 text-base font-semibold text-[#ffd479]">{reading}</p>}
              {editing && (
                <div className="mt-6">
                  <p className="text-base text-slate-300">Pick a tool, then tap the plan. Exits go on the outer edge.</p>
                  <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Tool">
                    {TOOLS.map(([q, name]) => <button key={q} type="button" role="radio" aria-checked={tool === q} onClick={() => setTool(q)} className={`min-h-11 cursor-pointer rounded-lg px-4 text-base font-semibold ${tool === q ? 'bg-white text-black' : 'bg-white/12 hover:bg-white/20'}`}>{name}</button>)}
                  </div>
                  <label className="mt-5 block text-base">Guests: <b className="tabular-nums">{plan.guests}</b>
                    <input type="range" min={20} max={200} step={5} value={plan.guests} onChange={(e) => { setPlan({ ...plan, guests: Number(e.target.value) }); setPicked('mine'); }} className="mt-2 block w-full accent-[#39ff88]" />
                  </label>
                </div>
              )}
              {problem && <p role="alert" className="mt-5 text-lg font-semibold text-[#ff8a6b]">{problem}</p>}
              <button type="button" disabled={Boolean(problem)} onClick={start} className={`${btn} mt-7 bg-[#ff5a2b] text-[#250700] hover:bg-[#ff7a52] disabled:opacity-40`}>Start the fight</button>
            </div>
            <PlanView club={club} fire={null} label={`${people} simulated people, ${plan.doors.length} ${plan.doors.length === 1 ? 'exit' : 'exits'}`}
              onPick={editing ? (c) => { if (tool === 'door' && !outside(c)) return; setPlan(paint(plan, c, tool)); setPicked('mine'); } : undefined} />
          </div>
        )}

        <div className={stage === 'plan' ? 'hidden' : 'mt-8 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'}>
          <div>
            {test && (
              <div className="mb-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
                <p className="font-display text-7xl font-bold leading-none tabular-nums sm:text-9xl"><span className="text-[#ff8a6b]">{test.before.traps}</span><span className="text-slate-400"> → </span><span className="text-[#5dff9d]">{test.after.traps}</span></p>
                <div className="flex rounded-xl bg-white/10 p-1" role="radiogroup" aria-label="Which club to show">
                  {([[false, 'Before'], [true, 'After']] as const).map(([v, name]) => <button key={name} type="button" role="radio" aria-checked={after === v} onClick={() => setAfter(v)} className={`min-h-11 cursor-pointer rounded-lg px-5 text-base font-semibold ${after === v ? 'bg-white text-black' : ''}`}>{name}</button>)}
                </div>
              </div>
            )}
            <canvas ref={wall} width={W} height={H} role="img" aria-label="Wall of simulated fires. Tap one to replay it."
              onClick={(e) => {
                const b = e.currentTarget.getBoundingClientRect(); const size = s * COLS + 3;
                const i = Math.floor((((e.clientY - b.top) / b.height) * H) / size) * per + Math.floor((((e.clientX - b.left) / b.width) * W) / size);
                const t = shown.current.tiles[i]; if (stage === 'done' && t) setShow({ fire: { ...t.fire }, label: `Fire ${i + 1}: ${Math.round(t.trapped)} trapped` });
              }}
              className={`w-full rounded-lg bg-[#141a17] ${stage === 'done' ? 'cursor-pointer' : ''}`} style={{ imageRendering: 'pixelated' }} />
            <p className="mt-3 text-base text-slate-300">One square is one fire. Red means at least {limit} of {people} people were caught in smoke or still inside after two minutes.{stage === 'done' && ' Tap a square to replay it.'}</p>
            {stage === 'fight' && (
              <div className="mt-5 flex flex-wrap items-end gap-x-12 gap-y-4">
                <p><span className="block text-base text-slate-300">Fires in this attack</span><b className="font-display text-5xl tabular-nums">{(now.do === 'attack' ? now.count : BUDGET).toLocaleString('en-IN')}</b></p>
                <p><span className="block text-base text-slate-300">Traps found</span><b className="font-display text-5xl tabular-nums text-[#ff8a6b]">{now.hits}</b></p>
                <button type="button" onClick={() => { hurry.current = true; }} className="min-h-11 cursor-pointer text-base font-semibold underline">Skip to the result</button>
              </div>
            )}
          </div>
          <div>
            <PlanView club={club} fire={show?.fire ?? null} isNew={isNew} label={show?.label ?? (stage === 'done' ? (after ? 'The club after repairs' : 'The club before repairs') : 'The club')}
              onPick={stage === 'done' ? (c) => { if (club.cells[c] === 'floor') setShow({ fire: { start: c, pace: 4, lean: 2, locked: null, cut: 0, dead: null }, label: 'Your fire' }); } : undefined} />
            {stage === 'done' && <p className="mt-3 text-base text-slate-300">Test a different fire location: tap the floor.</p>}
          </div>
        </div>

        {rounds.length > 0 && (
          <section className="mt-14">
            <h2 className="font-display text-3xl font-bold sm:text-4xl">Attack, repair, attack again</h2>
            <ol className="mt-6 divide-y divide-white/15 border-y border-white/15">
              {rounds.map((r, i) => (
                <li key={i} className="grid items-baseline gap-x-10 gap-y-1 py-5 sm:grid-cols-[14rem_1fr]">
                  <p><b className="font-display text-4xl tabular-nums text-[#ff8a6b]">{r.found}</b> <span className="text-lg text-slate-300">traps found</span></p>
                  <p className="text-xl">{r.repair ? <>Repair: <b>{r.repair}</b></> : i === ROUNDS ? 'The last word goes to the attacker. A person now decides if this is enough.' : <span className="text-slate-300">The defender is thinking.</span>}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {stage === 'done' && test && (
          <div className="mt-10 max-w-3xl space-y-4 text-lg text-slate-300">
            <p><b className="text-white">Keep every exit unlocked while guests are inside.</b> That is a rule, not a repair, so the defender may not offer it as a choice. The attacker still locks doors, because it happens.</p>
            {test.boxes && <p><b className="text-white">Box at the {test.boxes.name.toLowerCase()}:</b> it sees only its own smoke, so its advice is right in {Math.round(test.boxes.sure * 100)}% of these fires. A second smoke sensor at the {test.boxes.addSensor!.toLowerCase()} makes it {Math.round(test.boxes.sureAfter * 100)}%.</p>}
            <div className="flex flex-wrap gap-3 pt-3">
              <a href="/?halo-demo" className={`${btn} grid place-items-center bg-[#39ff88] text-[#04230f] hover:bg-[#7bffb0]`}>Now open the club</a>
              <button type="button" onClick={() => { setStage('plan'); setRepairs([]); setRounds([]); setShow(null); }} className={`${btn} bg-white/12 text-white hover:bg-white/20`}>Try another club</button>
            </div>
            <p className="pt-6 text-base text-slate-400">This is our own simple model with an invented club. It finds weak spots for a fire professional to check. It does not certify a building or set a safe number of guests.</p>
          </div>
        )}
      </div>
    </main>
  );
}
