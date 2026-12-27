import { burn, COLS, headcount, floorCells, makeRng, randomFire, smokeOrder, type Club, type Fire, type Result } from './burn';

/**
 * The hunter: a random forest learns from every fire which kind of fire traps people,
 * then picks the next fires to try. This is active learning, not a chat model.
 */
type Node = { f: number; at: number; l: Node; r: Node } | { v: number };
const LEAN = 4;
const far = (a: number, b: number) => Math.abs((a % COLS) - (b % COLS)) + Math.abs(Math.floor(a / COLS) - Math.floor(b / COLS));
/** What the forest sees of a fire: where, how fast, which way, what is locked or broken, and how far it is from each door and narrow place. */
export function features(f: Fire, hall: Club): number[] {
  const narrow = [...hall.plan.squares].flatMap((q, i) => (q === 'T' ? [i] : []));
  return [f.start % COLS, Math.floor(f.start / COLS), f.pace,
    ...Array.from({ length: LEAN }, (_, i) => +(f.lean === i)),
    ...hall.exits.map((d) => +(f.locked === d.id)), ...hall.exits.map((d) => +(f.dead === d.id)),
    narrow.length ? Math.min(...narrow.map((c) => far(f.start, c))) : 0,
    ...hall.exits.filter((_, i) => i !== 1 || hall.exits.length < 4).map((d) => far(f.start, d.cell))];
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
/** A fire counts as a trap when at least 12 of 104 people are trapped. Other plans use the same share. */
export const trapAt = (club: Club) => (headcount(club.plan) * 12) / 104;
/** Two fires are the same kind when start, direction, locked door and broken box are the same. Only the speed may differ. */
export const kindOf = (f: Fire) => `${f.start}|${f.locked}|${f.lean}|${f.dead}`;

export const FIRST = 200;

/** Yields after every fire so a page can draw it. The first FIRST are random, then the forest chooses. */
export function* hunt(hall: Club, budget: number, seed: number, useAi = true): Generator<Tried> {
  const rng = makeRng(seed);
  const X: number[][] = []; const y: number[] = []; const seen = new Set<string>();
  const run = (fire: Fire, by: Tried['by']): Tried => {
    const result = burn(hall, fire, 'boxes');
    X.push(features(fire, hall)); y.push(result.trapped); seen.add(kindOf(fire));
    return { fire, result, by };
  };
  // Fair to both: neither side may try the same kind of fire twice while new kinds are left
  const fresh = () => { let f = randomFire(rng, hall); for (let i = 0; i < 200 && seen.has(kindOf(f)); i++) f = randomFire(rng, hall); return f; };
  const first = useAi ? Math.min(FIRST, budget) : budget;
  for (let i = 0; i < first; i++) yield run(fresh(), 'random');
  while (X.length < budget) {
    const guess = trainForest(X, y, rng);
    const pool = Array.from({ length: 1200 }, () => randomFire(rng, hall)).filter((f) => !seen.has(kindOf(f)))
      .map((f) => { const g = guess(features(f, hall)); return { f, s: g.mean + 0.6 * g.spread }; }).sort((a, b) => b.s - a.s);
    let n = 0; const here = new Set<string>();
    for (const { f } of pool) {
      if (n >= 50 || X.length >= budget) break;
      if (here.has(kindOf(f))) continue;
      here.add(kindOf(f)); n++;
      yield run(f, 'ai');
    }
    if (!n) yield run(fresh(), 'random');
  }
}

/** What one box can and cannot know. It sees smoke at its own place only, so the same reading can need two different answers. */
export interface BoxCheck { box: string; name: string; sure: number; addSensor: string | null; sureAfter: number }
export function checkBoxes(hall: Club, fires: readonly Fire[], at = 15): BoxCheck[] {
  const stair = hall.plan.squares.indexOf('T');
  const boxes = [...hall.exits.map((e) => ({ id: e.id, name: e.name, cell: e.cell })), ...(stair >= 0 ? [{ id: 'stairs', name: 'Kitchen stairs', cell: stair }] : [])];
  const room = hall.plan.squares.indexOf('K');
  const middle = floorCells(hall).filter((c) => hall.plan.squares[c] === '.');
  const spots = [...boxes, ...(room >= 0 ? [{ id: 'kitchen-room', name: 'Kitchen', cell: room }] : []), { id: 'floor', name: 'Middle of the floor', cell: middle[Math.floor(middle.length / 2)] }];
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
function answer(hall: Club, smoke: Set<number>, f: Fire, cell: number): string {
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
