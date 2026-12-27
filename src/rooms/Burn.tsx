import { useEffect, useMemo, useRef, useState } from 'react';
import { burn, COLS, GUESTS, ROWS, STAFF, STAIRS, smokeOrder, trapClub, type Fire, type Frame } from '../shared/burn';
import { checkBoxes, DEADLY, hunt, kindOf, type BoxCheck, type Tried } from '../shared/hunt';
import type { Hall } from '../shared/hall';

/**
 * Before the doors open: a search tries to trap people in a small model of the club, a thousand times.
 * Every tile on the wall is one real run. Nothing here is drawn from a script.
 */
const BUDGET = 1000;
const FIRST = 250;
const SEED = 77;
const TOTAL = GUESTS + STAFF;
type Fixes = { door: boolean; unlock: boolean };
type Stage = 'ready' | 'hunting' | 'found';

const tint = (caught: number) => {
  const k = Math.min(1, (caught - 5) / 17);
  return k <= 0.05 ? '#1d2a24' : `rgb(${Math.round(70 + 185 * k)},${Math.round(52 + 60 * Math.max(0, k - 0.55))},${Math.round(40 - 20 * k)})`;
};
export const fixed = (f: Fire, x: Fixes): Fire => (x.unlock ? { ...f, locked: null } : f);

export function drawTile(ctx: CanvasRenderingContext2D, i: number, per: number, s: number, fire: Fire, caught: number, order: number[]) {
  const size = s * COLS + 3;
  const x0 = (i % per) * size; const y0 = Math.floor(i / per) * size;
  ctx.fillStyle = tint(caught);
  ctx.fillRect(x0, y0, s * COLS, s * ROWS);
  ctx.fillStyle = caught >= DEADLY ? '#ffd9a0' : '#5c7a69';
  const n = Math.min(order.length, 1 + Math.floor(24 / fire.pace));
  for (let k = 0; k < n; k++) ctx.fillRect(x0 + (order[k] % COLS) * s, y0 + Math.floor(order[k] / COLS) * s, s, s);
}

export const S = 72;
export function drawPlan(ctx: CanvasRenderingContext2D, hall: Hall, fire: Fire | null, fr: Frame | undefined) {
  ctx.clearRect(0, 0, S * COLS, S * ROWS);
  hall.cells.forEach((c, i) => {
    const x = (i % COLS) * S; const y = Math.floor(i / COLS) * S;
    if (c === 'wall') return;
    ctx.fillStyle = c === 'stage' ? '#3b2f4d' : c === 'bar' ? '#4a3527' : i < 20 || i === STAIRS ? '#2a2f3a' : '#1f2a25';
    ctx.fillRect(x + 1, y + 1, S - 2, S - 2);
  });
  if (fr) for (const c of fr.smoke) {
    const x = (c % COLS) * S; const y = Math.floor(c / COLS) * S;
    ctx.fillStyle = c === fr.smoke[0] ? '#ff5a2b' : '#7d8782';
    ctx.fillRect(x + 1, y + 1, S - 2, S - 2);
  }
  const dot = (c: number, k: number) => {
    const a = c * 12.9898 + k * 78.233; const u = Math.abs(Math.sin(a) * 43758.5) % 1; const v = Math.abs(Math.sin(a * 1.7) * 24634.6) % 1;
    ctx.beginPath(); ctx.arc((c % COLS) * S + 10 + u * (S - 20), Math.floor(c / COLS) * S + 10 + v * (S - 20), 6, 0, 7); ctx.fill();
  };
  ctx.fillStyle = '#f4f1e8';
  if (fr) fr.people.forEach((p, c) => { for (let k = 0; k < Math.round(p); k++) dot(c, k); });
  ctx.font = '600 21px "Red Hat Text", system-ui, sans-serif'; ctx.textAlign = 'center';
  for (const e of hall.exits) {
    const x = (e.cell % COLS) * S; const y = Math.floor(e.cell / COLS) * S;
    const bad = fire?.locked === e.id || fr?.smoke.includes(e.cell);
    ctx.fillStyle = bad ? '#ff4a3d' : '#39ff88';
    if (e.side === 'east') ctx.fillRect(x + S - 9, y + 5, 9, S - 10);
    if (e.side === 'west') ctx.fillRect(x, y + 5, 9, S - 10);
    if (e.side === 'south') ctx.fillRect(x + 5, y + S - 9, S - 10, 9);
    if (e.side === 'north') ctx.fillRect(x + 5, y, S - 10, 9);
  }
  ctx.fillStyle = '#d5dbe6';
  ctx.textAlign = 'right';
  ctx.fillText('Kitchen, below', 5.85 * S, S + 7);
  ctx.textAlign = 'center';
  ctx.fillText('Stairs', 8.35 * S, 2.6 * S);
  ctx.fillText('Stage', 5 * S, 3.6 * S);
  ctx.fillText('Bar', 4.5 * S, 9.6 * S);
}

function Plan({ hall, fire, onPick, label }: { hall: Hall; fire: Fire | null; onPick?: (cell: number) => void; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [clock, setClock] = useState({ t: 0, caught: 0, out: 0 });
  const frames = useMemo(() => {
    const f: Frame[] = [];
    if (fire) burn(hall, fire, 'boxes', (_, fr) => f.push(fr));
    return f;
  }, [hall, fire]);
  useEffect(() => {
    const cv = ref.current!; const ctx = cv.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    cv.width = S * COLS; cv.height = S * ROWS;
    let raf = 0; let last = -1; const t0 = performance.now();
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const n = frames.length;
      const t = !n ? 0 : still ? Math.min(n - 1, 30) : Math.min(n - 1, Math.floor((now - t0) / 110));
      if (t === last) return;
      last = t;
      const fr = frames[t];
      drawPlan(ctx, hall, fire, fr);
      setClock(fr ? { t: t + 1, caught: Math.round(fr.caught), out: Math.round(fr.out) } : { t: 0, caught: 0, out: 0 });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frames, hall, fire]);
  return (
    <figure>
      <canvas
        ref={ref} role="img" aria-label={`Floor plan. ${label}`}
        onClick={onPick ? (e) => {
          const b = e.currentTarget.getBoundingClientRect();
          const c = Math.floor(((e.clientY - b.top) / b.height) * ROWS) * COLS + Math.floor(((e.clientX - b.left) / b.width) * COLS);
          if (hall.cells[c] === 'floor') onPick(c);
        } : undefined}
        className={`w-full rounded-xl ${onPick ? 'cursor-crosshair' : ''}`}
      />
      <figcaption className="mt-3 flex flex-wrap justify-between gap-x-6 text-base text-slate-300">
        <span>{label}</span>
        {fire && <span className="tabular-nums"><b className="text-white">{clock.t} s</b> · {clock.out} out · <b className={clock.caught ? 'text-[#ff8a6b]' : 'text-white'}>{clock.caught} caught in smoke</b></span>}
      </figcaption>
    </figure>
  );
}

export function Burn() {
  const wall = useRef<HTMLCanvasElement>(null);
  const tried = useRef<Tried[]>([]);
  const [stage, setStage] = useState<Stage>('ready');
  const [count, setCount] = useState(0);
  const [hits, setHits] = useState({ random: 0, ai: 0 });
  const [fixes, setFixes] = useState<Fixes>({ door: false, unlock: false });
  const [show, setShow] = useState<{ fire: Fire; label: string } | null>(null);
  const [mine, setMine] = useState<number | null>(null);
  const [boxes, setBoxes] = useState<BoxCheck[]>([]);
  const base = useMemo(() => trapClub(), []);
  const hall = useMemo(() => trapClub({ kitchenDoor: fixes.door }), [fixes.door]);
  const per = useMemo(() => (innerWidth < 700 ? 25 : 40), []);
  const s = per === 25 ? 1 : 2;

  const start = () => {
    tried.current = [];
    setFixes({ door: false, unlock: false }); setShow(null); setMine(null); setHits({ random: 0, ai: 0 }); setCount(0);
    setStage('hunting');
  };
  useEffect(() => {
    if (stage !== 'hunting') return;
    const ctx = wall.current!.getContext('2d')!;
    ctx.clearRect(0, 0, wall.current!.width, wall.current!.height);
    const g = hunt(base, BUDGET, SEED);
    const began = performance.now();
    let raf = 0;
    const step = () => {
      const t0 = performance.now();
      // About eight seconds on any computer: slow ones do more fires in each frame
      while (tried.current.length < (t0 - began) * 0.125 && performance.now() - t0 < 45) {
        const n = g.next();
        if (n.done) break;
        const i = tried.current.push(n.value) - 1;
        drawTile(ctx, i, per, s, n.value.fire, n.value.result.caught, smokeOrder(n.value.fire, base));
      }
      const T = tried.current;
      setCount(T.length);
      setHits({ random: T.slice(0, FIRST).filter((x) => x.result.caught >= DEADLY).length, ai: T.slice(FIRST).filter((x) => x.result.caught >= DEADLY).length });
      if (T.length >= BUDGET) finish();
      else raf = requestAnimationFrame(step);
    };
    const finish = () => {
      const T = tried.current;
      setCount(T.length);
      setBoxes(checkBoxes(base, T.slice(0, FIRST).map((x) => x.fire), 30));
      const worst = T.filter((x) => x.result.caughtKitchen >= STAFF - 1).sort((a, b) => b.result.caught - a.result.caught)[0] ?? T[0];
      setShow({ fire: worst.fire, label: 'A trap the AI found: the kitchen' });
      setStage('found');
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [stage, base, per, s]);

  // Same thousand fires, with the repairs the owner ticked
  const now = useMemo(() => {
    if (stage !== 'found') return null;
    const r = tried.current.map((x) => (fixes.door || fixes.unlock ? burn(hall, fixed(x.fire, fixes), 'boxes') : x.result));
    return { r, deadly: r.filter((x) => x.caught >= DEADLY).length, kitchen: r.filter((x) => x.caught >= DEADLY && x.caughtKitchen >= STAFF / 2).length };
  }, [stage, fixes, hall]);
  useEffect(() => {
    if (!now) return;
    const ctx = wall.current!.getContext('2d')!;
    ctx.clearRect(0, 0, wall.current!.width, wall.current!.height);
    tried.current.forEach((x, i) => { const f = fixed(x.fire, fixes); drawTile(ctx, i, per, s, f, now.r[i].caught, smokeOrder(f, hall)); });
  }, [now, fixes, hall, per, s]);

  const before = stage === 'found' ? tried.current.filter((x) => x.result.caught >= DEADLY).length : 0;
  const kinds = stage === 'found' ? new Set(tried.current.filter((x) => x.result.caught >= DEADLY).map((x) => kindOf(x.fire))).size : 0;
  const worst = stage === 'found' ? Math.round(Math.max(...tried.current.map((x) => x.result.caught))) : 0;
  const stairs = boxes.find((b) => b.box === 'stairs');
  const rate = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const pick = (cell: number) => {
    const fire: Fire = { start: cell, pace: 4, lean: 2, locked: fixes.unlock ? null : 'garden', cut: 0, dead: null };
    setMine(Math.round(burn(hall, fire, 'boxes').caught));
    setShow({ fire, label: 'Your fire' });
  };
  const btn = 'min-h-14 cursor-pointer rounded-xl px-7 text-lg font-semibold';
  const W = (s * COLS + 3) * per - 3; const H = (s * ROWS + 3) * Math.ceil(BUDGET / per) - 3;
  const tick = (on: boolean) => <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-md border-2 text-lg font-bold ${on ? 'border-[#39ff88] bg-[#39ff88] text-[#04230f]' : 'border-slate-400'}`}>{on ? '✓' : ''}</span>;

  return (
    <main className="min-h-screen bg-[#0f1210] text-slate-100">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-5 sm:px-8">
        <a href="/" className="font-display text-xl font-bold hover:underline">SoundHalo</a>
        <a href="/?halo-demo" className="grid min-h-11 place-items-center text-base font-medium hover:underline">Cut the power</a>
      </header>
      <div className="mx-auto max-w-[1240px] px-5 pb-20 sm:px-8">
        <h1 className="font-display max-w-4xl text-4xl font-bold leading-[1.05] sm:text-6xl">
          {stage === 'ready' ? 'Can our AI trap people in this club?' : stage === 'hunting' ? 'Trying to trap them' : now && now.deadly < before ? `${before} deadly fires became ${now.deadly}` : `It found ${before} deadly fires`}
        </h1>
        <p className="mt-4 max-w-3xl text-lg text-slate-300 sm:text-xl">
          {stage === 'ready' ? `${TOTAL} simulated people, four doors, a kitchen below. It will burn the club ${BUDGET.toLocaleString('en-IN')} times before opening night.`
            : stage === 'hunting' ? (count <= FIRST ? 'First it tries fires at random, to learn.' : 'Now it chooses. It goes where it expects people to be caught, so the wall turns red.')
              : 'Each square is one fire in the club. Red means many people were caught in smoke. Tick a repair and the same fires burn again.'}
        </p>

        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <canvas ref={wall} width={W} height={H} role="img" aria-label={`Wall of ${count} simulated fires`} className="w-full rounded-lg bg-[#141a17]" style={{ imageRendering: 'pixelated' }} />
            <dl className="mt-5 flex flex-wrap gap-x-12 gap-y-4" aria-live={stage === 'hunting' ? 'off' : 'polite'}>
              <div><dt className="text-base text-slate-300">Fires tried</dt><dd className="font-display text-4xl font-bold tabular-nums">{count.toLocaleString('en-IN')}</dd></div>
              <div><dt className="text-base text-slate-300">Deadly, at random</dt><dd className="font-display text-4xl font-bold tabular-nums">{rate(hits.random, Math.min(count, FIRST))}%</dd></div>
              <div><dt className="text-base text-slate-300">Deadly, when the AI chooses</dt><dd className="font-display text-4xl font-bold tabular-nums text-[#ff8a6b]">{rate(hits.ai, count - FIRST > 0 ? count - FIRST : 0)}%</dd></div>
            </dl>
            {stage === 'ready' && <button type="button" onClick={start} className={`${btn} mt-7 bg-[#ff5a2b] text-[#250700] hover:bg-[#ff7a52]`}>Burn it {BUDGET.toLocaleString('en-IN')} times</button>}
            {stage === 'found' && <button type="button" onClick={start} className="mt-6 min-h-11 cursor-pointer text-base font-semibold underline">Watch the search again</button>}
          </div>

          <div>
            <Plan hall={hall} fire={show ? fixed(show.fire, fixes) : null} onPick={stage === 'found' ? pick : undefined} label={show?.label ?? 'The club, with its kitchen below'} />
            {stage === 'found' && (
              <p className="mt-3 text-base text-slate-300">
                {mine === null ? <>Think you can do worse? Tap the floor and start your own fire. The AI’s worst caught <b className="text-white">{worst}</b>.</>
                  : <>Your fire caught <b className="text-white">{mine}</b>. The AI’s worst caught <b className="text-white">{worst}</b>. {mine > worst ? 'You beat it.' : 'Try another spot.'}</>}
              </p>
            )}
          </div>
        </div>

        {stage === 'found' && now && (
          <section className="mt-14">
            <h2 className="font-display text-3xl font-bold sm:text-4xl">What to repair before opening</h2>
            <div className="mt-6 divide-y divide-white/15 border-y border-white/15">
              <button type="button" aria-pressed={fixes.door} onClick={() => setFixes((f) => ({ ...f, door: !f.door }))} className="flex w-full cursor-pointer items-start gap-5 py-5 text-left hover:bg-white/5">
                {tick(fixes.door)}
                <span><b className="block text-xl">Give the kitchen a second door</b><span className="text-lg text-slate-300">It has one stair. When smoke takes the stair, all {STAFF} staff below are cut off.</span></span>
              </button>
              <button type="button" aria-pressed={fixes.unlock} onClick={() => setFixes((f) => ({ ...f, unlock: !f.unlock }))} className="flex w-full cursor-pointer items-start gap-5 py-5 text-left hover:bg-white/5">
                {tick(fixes.unlock)}
                <span><b className="block text-xl">Keep every door unlocked while guests are inside</b><span className="text-lg text-slate-300">One locked door sends its people into the queue at another.</span></span>
              </button>
              {stairs?.addSensor && (
                <div className="flex items-start gap-5 py-5">
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md bg-[#ffd9a0] text-lg font-bold text-black">!</span>
                  <span><b className="block text-xl">The stair box cannot be trusted alone</b><span className="text-lg text-slate-300">It sees only its own smoke, so its advice is right in {Math.round(stairs.sure * 100)}% of fires. One more smoke sensor at the {stairs.addSensor.toLowerCase()} makes it {Math.round(stairs.sureAfter * 100)}%.</span></span>
                </div>
              )}
            </div>
            <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-5" role="status">
              <p className="font-display text-3xl font-bold tabular-nums sm:text-5xl"><span className="text-[#ff8a6b]">{before}</span>{(fixes.door || fixes.unlock) && <> → <span className="text-[#5dff9d]">{now.deadly}</span></>} <span className="font-sans text-lg font-medium text-slate-300">deadly fires of {BUDGET.toLocaleString('en-IN')}</span></p>
              <a href="/?halo-demo" className={`${btn} grid place-items-center bg-[#39ff88] text-[#04230f] hover:bg-[#7bffb0]`}>Now cut the power</a>
            </div>
            <p className="mt-10 max-w-3xl text-base text-slate-400">
              A fire is called deadly here when at least {DEADLY} of {TOTAL} simulated people are caught in smoke. {kinds} different kinds were found. This is our own simple model with an invented club. It finds weak spots to check, it does not certify a building or set a safe number of guests.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
