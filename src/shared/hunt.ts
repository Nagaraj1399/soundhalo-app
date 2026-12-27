import { cellIndex, type Hall } from './hall';
import { burn, COLS, floorCells, makeRng, randomFire, smokeOrder, STAIRS, type Fire, type Result } from './burn';

/**
 * The hunter: a random forest learns from every fire which kind of fire traps people,
 * then picks the next fires to try. This is active learning, not a chat model.
 */
type Node = { f: number; at: number; l: Node; r: Node } | { v: number };
const LEAN = 4;
export const FEATURES = ['start column', 'start row', 'pace', 'leans east', 'leans west', 'leans south', 'leans north', 'main locked', 'side locked', 'garden locked', 'terrace locked', 'main box dead', 'side box dead', 'garden box dead', 'terrace box dead', 'distance to stairs', 'distance to main', 'distance to garden', 'distance to terrace'];
const DOORS = ['main', 'kitchen', 'garden', 'terrace'];
const far = (a: number, b: number) => Math.abs((a % COLS) - (b % COLS)) + Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS));
export function features(f: Fire): number[] {
  return [f.start % COLS, Math.floor(f.start / COLS), f.pace,
    ...Array.from({ length: LEAN }, (_, i) => +(f.lean === i)),
    ...DOORS.map((d) => +(f.locked === d)), ...DOORS.map((d) => +(f.dead === d)),
    far(f.start, STAIRS), far(f.start, cellIndex(9, 6, COLS)), far(f.start, cellIndex(0, 6, COLS)), far(f.start, cellIndex(8, 9, COLS))];
}
function grow(X: number[][], y: number[], idx: number[], rng: () => number, depth: number): Node {
  const mean = idx.reduce((s, i) => s + y[i], 0) / idx.length;
  if (depth === 0 || idx.length < 6) return { v: mean };
  let best: { f: number; at: number; gain: number } | null = null;
  for (let k = 0; k < 9; k++) {
    const f = Math.floor(rng() * X[0].length);
    const at = X[idx[Math.floor(rng() * idx.length)]][f];
    let nl = 0; let sl = 0; let sr = 0;
    for (const i of idx) if (X[i][f] <= at) { nl++; sl += y[i]; } else sr += y[i];
    const nr = idx.length - nl;
    if (nl < 2 || nr < 2) continue;
    const gain = (sl * sl) / nl + (sr * sr) / nr;
    if (!best || gain > best.gain) best = { f, at, gain };
  }
  if (!best) return { v: mean };
  const b = best;
  return { f: b.f, at: b.at, l: grow(X, y, idx.filter((i) => X[i][b.f] <= b.at), rng, depth - 1), r: grow(X, y, idx.filter((i) => X[i][b.f] > b.at), rng, depth - 1) };
}
const ask = (n: Node, x: number[]): number => ('v' in n ? n.v : ask(x[n.f] <= n.at ? n.l : n.r, x));
export function trainForest(X: number[][], y: number[], rng: () => number, trees = 24): (x: number[]) => { mean: number; spread: number } {
  const forest = Array.from({ length: trees }, () => grow(X, y, X.map(() => Math.floor(rng() * X.length)), rng, 9));
  return (x) => {
    const p = forest.map((t) => ask(t, x));
    const mean = p.reduce((a, b) => a + b, 0) / p.length;
    return { mean, spread: Math.sqrt(p.reduce((a, b) => a + (b - mean) ** 2, 0) / p.length) };
  };
}

export interface Tried { fire: Fire; result: Result; by: 'random' | 'ai' }
/** A fire is deadly in our model when at least this many people are caught in smoke. */
export const DEADLY = 12;
export const kindOf = (f: Fire) => `${f.start}|${f.locked}|${f.lean}`;

/** Yields after every fire so a page can draw it. The first 250 are random, then the forest chooses. */
export function* hunt(hall: Hall, budget: number, seed: number, useAi = true): Generator<Tried> {
  const rng = makeRng(seed);
  const X: number[][] = []; const y: number[] = []; const seen = new Set<string>();
  const run = (fire: Fire, by: Tried['by']): Tried => {
    const result = burn(hall, fire, 'boxes');
    X.push(features(fire)); y.push(result.caught); seen.add(kindOf(fire));
    return { fire, result, by };
  };
  const first = useAi ? Math.min(250, budget) : budget;
  for (let i = 0; i < first; i++) yield run(randomFire(rng, hall), 'random');
  while (X.length < budget) {
    const guess = trainForest(X, y, rng);
    const pool = Array.from({ length: 1200 }, () => randomFire(rng, hall)).filter((f) => !seen.has(kindOf(f)))
      .map((f) => { const g = guess(features(f)); return { f, s: g.mean + 0.6 * g.spread }; }).sort((a, b) => b.s - a.s);
    let n = 0; const here = new Set<string>();
    for (const { f } of pool) {
      if (n >= 50 || X.length >= budget) break;
      if (here.has(kindOf(f))) continue;
      here.add(kindOf(f)); n++;
      yield run(f, 'ai');
    }
    if (!n) yield run(randomFire(rng, hall), 'random');
  }
}

/** What one box can and cannot know. It sees smoke at its own place only, so the same reading can need two different answers. */
export interface BoxCheck { box: string; name: string; sure: number; addSensor: string | null; sureAfter: number }
export function checkBoxes(hall: Hall, fires: readonly Fire[], at = 15): BoxCheck[] {
  const boxes = [...hall.exits.map((e) => ({ id: e.id, name: e.name, cell: e.cell })), { id: 'stairs', name: 'Kitchen stairs', cell: STAIRS }];
  const spots = [...boxes, { id: 'kitchen-room', name: 'Kitchen', cell: cellIndex(7, 1, COLS) }, { id: 'stage', name: 'In front of the stage', cell: cellIndex(5, 4, COLS) }];
  const rows = fires.map((f) => { const s = new Set(smokeOrder(f, hall).slice(0, 1 + Math.floor(at / f.pace))); return { s, f }; });
  const vote = (box: (typeof boxes)[0], sensors: number[]) => {
    const t = new Map<string, Map<string, number>>();
    for (const { s, f } of rows) {
      const seen = sensors.map((c) => +s.has(c)).join('');
      const a = answer(hall, s, f, box.cell);
      const m = t.get(seen) ?? new Map<string, number>(); m.set(a, (m.get(a) ?? 0) + 1); t.set(seen, m);
    }
    let ok = 0; for (const m of t.values()) ok += Math.max(...m.values());
    return ok / rows.length;
  };
  return boxes.map((b) => {
    const sure = vote(b, [b.cell]);
    let best: { name: string; v: number } | null = null;
    for (const sp of spots) if (sp.cell !== b.cell) { const v = vote(b, [b.cell, sp.cell]); if (!best || v > best.v) best = { name: sp.name, v }; }
    const helps = best && best.v > sure + 0.02;
    return { box: b.id, name: b.name, sure, addSensor: helps ? best!.name : null, sureAfter: helps ? best!.v : sure };
  });
}
/** The right answer at one place: come this way, or go somewhere else. */
function answer(hall: Hall, smoke: Set<number>, f: Fire, cell: number): string {
  if (smoke.has(cell)) return 'stay away';
  const q = [cell]; const seen = new Set(q);
  for (let h = 0; h < q.length; h++) {
    const c = q[h]; const e = hall.exits.find((d) => d.cell === c && d.id !== f.locked);
    if (e) return e.cell === cell ? 'come here' : `go to ${e.name}`;
    const x = c % COLS;
    for (const n of [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) if (n >= 0 && n < hall.cells.length && hall.cells[n] === 'floor' && !smoke.has(n) && !seen.has(n)) { seen.add(n); q.push(n); }
  }
  return 'no way out';
}
export { floorCells };
