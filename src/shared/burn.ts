import { cellIndex, type Hall, type HallCell, type HallExit } from './hall';

/**
 * "The club burns before it opens."
 * A small, fast crowd model that a search can run thousands of times. Pure, seeded and tested.
 * People are counted per floor square, doors let 1.3 people a second through each metre of width.
 */
export const COLS = 10;
export const ROWS = 10;
export const STAIRS = cellIndex(9, 2, COLS);
export const KITCHEN_DOOR: HallExit = { id: 'kitchen-out', name: 'New kitchen door', cell: cellIndex(6, 0, COLS), side: 'north', width: 1 };

/** The demo club with the kitchen below it. Rows 0-1 are the kitchen, (9,2) is the only stair, rows 3-9 are the club. */
export function trapClub(fixes: { kitchenDoor?: boolean } = {}): Hall {
  const cells: HallCell[] = Array.from({ length: COLS * ROWS }, () => 'floor');
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < 2; r++) if (c < 6) cells[cellIndex(c, r, COLS)] = 'wall';
    if (c !== 9) cells[cellIndex(c, 2, COLS)] = 'wall';
  }
  cells[cellIndex(0, 3, COLS)] = 'wall';
  for (let c = 2; c <= 7; c++) cells[cellIndex(c, 3, COLS)] = 'stage';
  for (let c = 2; c <= 6; c++) cells[cellIndex(c, 9, COLS)] = 'bar';
  const exits: HallExit[] = [
    { id: 'main', name: 'Main door', cell: cellIndex(9, 6, COLS), side: 'east', width: 1.6 },
    { id: 'kitchen', name: 'Side door', cell: cellIndex(0, 9, COLS), side: 'west', width: 1.0 },
    { id: 'garden', name: 'Garden door', cell: cellIndex(0, 6, COLS), side: 'west', width: 1.6 },
    { id: 'terrace', name: 'Terrace door', cell: cellIndex(8, 9, COLS), side: 'south', width: 1.2 },
  ];
  if (fixes.kitchenDoor) exits.push(KITCHEN_DOOR);
  return {
    name: 'Demo club with a kitchen below', cols: COLS, rows: ROWS, cells, exits, safePlaces: [],
    blockedDoor: { id: 'stairs', name: 'Kitchen stairs', label: 'No way out', cell: cellIndex(9, 3, COLS), wallCell: STAIRS, side: 'north' },
  };
}
export const isKitchen = (cell: number) => cell < 2 * COLS || cell === STAIRS;

export interface Fire {
  /** Square where it starts */ start: number;
  /** Seconds until smoke takes one more square */ pace: number;
  /** Which way the smoke leans: 0 east, 1 west, 2 south, 3 north */ lean: number;
  /** Door that turns out to be locked, or null */ locked: string | null;
  /** Second at which the mains power fails */ cut: number;
  /** Exit box that is broken, or null */ dead: string | null;
}
export type Guide = 'none' | 'mains' | 'boxes';
export interface Result { caught: number; caughtKitchen: number; lastOut: number; out: number }
export interface Frame { smoke: number[]; people: Float32Array; caught: number; out: number }

export const LIMIT = 120;
export const GUESTS = 90;
export const STAFF = 14;
/** Our assumptions. Nobody has measured them in a real club yet. */
export const FOLLOW = 0.7;
export const FOLLOW_PANIC_DOWN = 0.12;

const LEAN = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 0x100000000; };
}
export const floorCells = (hall: Hall) => hall.cells.flatMap((c, i) => (c === 'floor' ? [i] : []));

export function randomFire(rng: () => number, hall: Hall): Fire {
  const floor = floorCells(hall);
  const ids = ['main', 'kitchen', 'garden', 'terrace'];
  const pick = (p: number) => { const a = rng(); const b = rng(); return a < p ? ids[Math.floor(b * ids.length)] : null; };
  return { start: floor[Math.floor(rng() * floor.length)], pace: 3 + rng() * 7, lean: Math.floor(rng() * 4), locked: pick(0.4), cut: rng() * 40, dead: pick(0.25) };
}

function field(hall: Hall, from: number[], smoke: Uint8Array): Int16Array {
  const d = new Int16Array(hall.cells.length).fill(-1);
  const q: number[] = [];
  for (const c of from) if (!smoke[c]) { d[c] = 0; q.push(c); }
  for (let h = 0; h < q.length; h++) {
    const c = q[h]; const x = c % COLS;
    for (const n of [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) {
      if (n < 0 || n >= d.length || d[n] !== -1 || hall.cells[n] !== 'floor' || smoke[n]) continue;
      d[n] = d[c] + 1; q.push(n);
    }
  }
  return d;
}

/** Order in which smoke takes the squares. It creeps along the floor and does not pass through walls. */
export function smokeOrder(f: Fire, hall: Hall): number[] {
  const d = field(hall, [f.start], new Uint8Array(hall.cells.length));
  const [lx, ly] = LEAN[f.lean];
  const x0 = f.start % COLS; const y0 = Math.floor(f.start / COLS);
  return floorCells(hall).filter((c) => d[c] >= 0)
    .map((c) => ({ c, k: d[c] - 0.55 * ((c % COLS - x0) * lx + (Math.floor(c / COLS) - y0) * ly) }))
    .sort((a, b) => a.k - b.k || a.c - b.c).map((v) => v.c);
}

/** Runs one fire. Two groups share the floor: people who follow the guide, and people who run to the door they know. */
export function burn(hall: Hall, f: Fire, guide: Guide, onFrame?: (t: number, fr: Frame) => void): Result {
  const n = hall.cells.length;
  const order = smokeOrder(f, hall);
  const smoke = new Uint8Array(n);
  const people = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]; // follow, main-door, lost (runs down)
  const club = floorCells(hall).filter((c) => !isKitchen(c));
  const kitchen = floorCells(hall).filter((c) => c < 2 * COLS);
  const share = guide === 'none' ? 0 : FOLLOW;
  for (const c of club) {
    const g = GUESTS / club.length;
    people[0][c] = g * share;
    people[2][c] = g * (1 - share) * FOLLOW_PANIC_DOWN;
    people[1][c] = g * (1 - share) * (1 - FOLLOW_PANIC_DOWN);
  }
  for (const c of kitchen) { people[0][c] = (STAFF / kitchen.length) * share; people[1][c] = (STAFF / kitchen.length) * (1 - share); }
  const total = GUESTS + STAFF;
  let out = 0; let caught = 0; let caughtKitchen = 0; let lastOut = 0; let taken = -1; let mainsDead = false; let key = '';
  const open = hall.exits.filter((e) => e.id !== f.locked);
  let fields = new Map<string, Int16Array>();
  let known = field(hall, open.map((e) => e.cell), smoke);
  let down = field(hall, [cellIndex(8, 1, COLS)], smoke);
  const inside = () => people[0].reduce((a, b) => a + b, 0) + people[1].reduce((a, b) => a + b, 0) + people[2].reduce((a, b) => a + b, 0);
  for (let t = 0; t < LIMIT; t++) {
    const want = Math.min(order.length, 1 + Math.floor(t / f.pace));
    if (want !== taken) {
      for (let i = Math.max(0, taken); i < want; i++) {
        const c = order[i]; smoke[c] = 1;
        for (const g of people) { if (isKitchen(c)) caughtKitchen += g[c]; caught += g[c]; g[c] = 0; }
      }
      taken = want; key = '';
    }
    if (guide === 'mains' && !mainsDead && t >= f.cut) { mainsDead = true; for (let c = 0; c < n; c++) { people[1][c] += people[0][c]; people[0][c] = 0; } }
    if (!key) {
      key = 'x';
      fields = new Map(open.filter((e) => !smoke[e.cell]).map((e) => [e.id, field(hall, [e.cell], smoke)]));
      known = field(hall, open.filter((e) => !smoke[e.cell]).map((e) => e.cell), smoke);
      down = field(hall, [cellIndex(8, 1, COLS)], smoke);
    }
    if (t === 25) { for (let c = 0; c < n; c++) { people[1][c] += people[2][c]; people[2][c] = 0; } }
    // Doors
    for (const e of open) {
      if (smoke[e.cell]) continue;
      let room = 1.3 * e.width;
      for (const g of people) { const go = Math.min(room, g[e.cell]); g[e.cell] -= go; room -= go; out += go; if (go > 0.02) lastOut = t + 1; }
    }
    // Queue lengths per door steer the followers. A broken box cannot call people to its door.
    const load: Record<string, number> = {};
    if (share) for (const e of open) { let q = 0; const d = fields.get(e.id); if (d) for (let c = 0; c < n; c++) if (d[c] >= 0 && d[c] <= 3) q += people[0][c] + people[1][c]; load[e.id] = q / (1.3 * e.width); }
    const moves: [Float32Array, number, number, number][] = [];
    const main = fields.get('main');
    for (let gi = 0; gi < 3; gi++) {
      const g = people[gi];
      for (let c = 0; c < n; c++) {
        if (g[c] < 1e-4) continue;
        let d = known;
        if (gi === 1 && main && main[c] >= 0 && t < 40) d = main;
        if (gi === 2) d = down;
        if (gi === 0) {
          let best = Infinity;
          for (const e of open) { if (e.id === f.dead) continue; const fd = fields.get(e.id); if (!fd || fd[c] < 0) continue; const cost = fd[c] * 1.5 + (load[e.id] ?? 0) * 0.8; if (cost < best) { best = cost; d = fd; } }
        }
        if (d[c] <= 0) continue;
        let to = -1; const x = c % COLS;
        for (const m of [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) if (m >= 0 && m < n && d[m] >= 0 && d[m] < d[c] && (to < 0 || crowd(people, m) < crowd(people, to))) to = m;
        if (to >= 0) moves.push([g, c, to, g[c] * 0.65]);
      }
    }
    for (const [g, a, b, amount] of moves) { const go = Math.max(0, Math.min(amount, 14 - crowd(people, b), a === STAIRS || b === STAIRS ? 1.2 : 99, g[a])); g[a] -= go; g[b] += go; }
    if (onFrame) { const sum = new Float32Array(n); for (const g of people) for (let c = 0; c < n; c++) sum[c] += g[c]; onFrame(t, { smoke: order.slice(0, taken), people: sum, caught, out }); }
    if (inside() < 0.5) break;
  }
  const left = inside();
  if (left >= 0.5) { let k = 0; for (const g of people) for (let c = 0; c < n; c++) if (isKitchen(c)) k += g[c]; caught += left; caughtKitchen += k; lastOut = LIMIT; }
  return { caught: Math.min(total, caught), caughtKitchen, lastOut, out };
}
const crowd = (p: Float32Array[], c: number) => p[0][c] + p[1][c] + p[2][c];
