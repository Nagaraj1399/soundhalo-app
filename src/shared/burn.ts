import { cellIndex, type Hall, type HallCell, type HallSide } from './hall';

/**
 * "The club burns before it opens."
 * A small, fast crowd model that a search can run thousands of times. Pure, seeded and tested.
 * People are counted per floor square, doors let 1.3 people a second through each metre of width.
 */
export const COLS = 10;
export const ROWS = 10;
export const STAIRS = cellIndex(9, 2, COLS);

/** What one square of a plan can be. Kitchen squares hold staff, a narrow square lets one person through at a time. */
export type Square = '.' | '#' | 'S' | 'B' | 'K' | 'T';
export interface PlanDoor { id: string; name: string; cell: number; side: HallSide; width: number }
/** A club as a person can draw it: 100 squares and its doors. The first door is the one guests came in by. */
export interface Plan {
  squares: string; doors: PlanDoor[]; guests: number; staff: number;
  /** People per square as the cameras see them now. Without it, guests are spread evenly. */ crowd?: readonly number[];
}
export const headcount = (p: Plan) => (p.crowd ? p.crowd.reduce((a, b) => a + b, 0) : p.guests) + (p.squares.includes('K') ? p.staff : 0);
export interface Club extends Hall { plan: Plan }

export const DEMO: Plan = {
  squares: [
    '######KKKK',
    '######KKKK',
    '#########T',
    '#.SSSSSS..',
    '..........',
    '..........',
    '..........',
    '..........',
    '..........',
    '..BBBBB...',
  ].join(''),
  doors: [
    { id: 'main', name: 'Main door', cell: 69, side: 'east', width: 1.6 },
    { id: 'kitchen', name: 'Side door', cell: 90, side: 'west', width: 1.0 },
    { id: 'garden', name: 'Garden door', cell: 60, side: 'west', width: 1.6 },
    { id: 'terrace', name: 'Terrace door', cell: 98, side: 'south', width: 1.2 },
  ],
  guests: 90,
  staff: 14,
};
export const KITCHEN_DOOR: PlanDoor = { id: 'kitchen-out', name: 'New kitchen door', cell: 6, side: 'north', width: 1 };

const KIND: Record<string, HallCell> = { '.': 'floor', K: 'floor', T: 'floor', '#': 'wall', S: 'stage', B: 'bar' };
export function clubOf(plan: Plan): Club {
  return {
    name: 'Club', cols: COLS, rows: ROWS, cells: [...plan.squares].map((q) => KIND[q] ?? 'wall'), exits: plan.doors, safePlaces: [],
    blockedDoor: { id: 'stairs', name: 'Stairs', label: 'No way out', cell: STAIRS, wallCell: STAIRS, side: 'north' }, plan,
  };
}
/** The demo club with the kitchen below it, with or without a second kitchen door. */
export const trapClub = (fixes: { kitchenDoor?: boolean } = {}): Club =>
  clubOf(fixes.kitchenDoor ? { ...DEMO, doors: [...DEMO.doors, KITCHEN_DOOR] } : DEMO);
export const isBack = (club: Club, cell: number) => club.plan.squares[cell] === 'K' || club.plan.squares[cell] === 'T';

/** A plan that cannot be burned, in words a person can act on. Null when it is fine. */
export function planProblem(p: Plan): string | null {
  if (p.squares.length !== COLS * ROWS || /[^.#SBKT]/.test(p.squares)) return 'The plan must be 10 by 10 squares.';
  if (!p.doors.length) return 'Add at least one door.';
  if (p.doors.length > 8) return 'Use 8 doors at most.';
  if ([...p.squares].filter((q) => q === '.').length < 8) return 'Leave at least 8 squares of floor for guests.';
  const open = (q: string) => q === '.' || q === 'K' || q === 'T';
  for (const d of p.doors) if (!open(p.squares[d.cell])) return `${d.name} must stand on open floor.`;
  const d = field(clubOf(p), p.doors.map((e) => e.cell), new Uint8Array(100));
  const cut = [...p.squares].findIndex((q, i) => open(q) && d[i] < 0);
  return cut < 0 ? null : 'Some floor has no way to any door. Join it with stairs or floor.';
}

export interface Fire {
  /** Square where it starts */ start: number;
  /** Seconds until smoke takes one more square */ pace: number;
  /** Which way the smoke leans: 0 east, 1 west, 2 south, 3 north */ lean: number;
  /** Door that turns out to be locked, or null */ locked: string | null;
  /** Second at which the mains power fails */ cut: number;
  /** Exit box that is broken, or null */ dead: string | null;
}
export type Guide = 'none' | 'mains' | 'boxes';
export interface Result {
  /** Caught in smoke, or still inside after LIMIT seconds */ trapped: number;
  smoke: number; left: number; trappedBack: number; lastOut: number; out: number;
}
export interface Frame { smoke: number[]; people: Float32Array; trapped: number; out: number; calling: string[] }

export const LIMIT = 120;
export const GUESTS = DEMO.guests;
export const STAFF = DEMO.staff;
/** Our assumptions: 7 in 10 follow a box, and some of the others run down to the back rooms. Nobody has measured them in a real club yet. */
export const FOLLOW = 0.7;
export const FOLLOW_PANIC_DOWN = 0.12;

const LEAN = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 0x100000000; };
}
export const floorCells = (hall: Hall) => hall.cells.flatMap((c, i) => (c === 'floor' ? [i] : []));

export function randomFire(rng: () => number, hall: Club): Fire {
  const floor = floorCells(hall);
  const ids = hall.plan.doors.map((d) => d.id);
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

/**
 * Runs one fire. Four groups share the floor: people who follow the boxes, people who run to the door they came in by,
 * people who run down to the back rooms, and people who found a locked door and now know better.
 *
 * A box only knows its own place: smoke on its own square, its own door contact, its own battery. It calls or it sends
 * people back. It never knows about queues or about smoke round the corner, and neither does this model.
 */
export function burn(club: Club, f: Fire, guide: Guide, onFrame?: (t: number, fr: Frame) => void): Result {
  const n = club.cells.length;
  const { squares, guests, staff } = club.plan;
  const order = smokeOrder(f, club);
  const smoke = new Uint8Array(n);
  const people = Array.from({ length: 4 }, () => new Float32Array(n));
  const [follow, habit, down, wise] = people;
  const back = [...squares].map((q) => q === 'K' || q === 'T');
  const floor = floorCells(club);
  const front = floor.filter((c) => !back[c]);
  const kitchen = floor.filter((c) => squares[c] === 'K');
  const share = guide === 'none' ? 0 : FOLLOW;
  const lost = kitchen.length ? FOLLOW_PANIC_DOWN : 0;
  for (const c of front) {
    const g = club.plan.crowd ? club.plan.crowd[c] : guests / front.length;
    follow[c] = g * share; down[c] = g * (1 - share) * lost; habit[c] = g * (1 - share) * (1 - lost);
  }
  for (const c of kitchen) { follow[c] = (staff / kitchen.length) * share; habit[c] = (staff / kitchen.length) * (1 - share); }
  const crowd = (c: number) => follow[c] + habit[c] + down[c] + wise[c];
  const inside = () => { let t = 0; for (const c of floor) t += crowd(c); return t; };
  const move = (from: Float32Array, to: Float32Array) => { for (const c of floor) { to[c] += from[c]; from[c] = 0; } };
  const first = club.exits[0];
  let out = 0; let caught = 0; let caughtBack = 0; let lastOut = 0; let taken = 0; let changed = true; let mains = true;
  let toCalls: Int16Array = new Int16Array(n); let toAny = toCalls; let toOpen = toCalls; let toFirst = toCalls; let toDown = toCalls; let calling: string[] = [];
  for (let t = 0; t < LIMIT; t++) {
    const want = Math.min(order.length, 1 + Math.floor(t / f.pace));
    for (; taken < want; taken++) {
      const c = order[taken]; smoke[c] = 1; changed = true;
      const k = crowd(c); caught += k; if (back[c]) caughtBack += k;
      for (const g of people) g[c] = 0;
    }
    if (guide === 'mains' && mains && t >= f.cut) { mains = false; move(follow, habit); }
    if (t === 25) move(down, wise);
    if (changed) {
      changed = false;
      const clear = club.exits.filter((e) => !smoke[e.cell]);
      const calls = clear.filter((e) => e.id !== f.locked && e.id !== f.dead);
      calling = share && mains ? calls.map((e) => e.id) : [];
      toAny = field(club, clear.map((e) => e.cell), smoke);
      toOpen = field(club, clear.filter((e) => e.id !== f.locked).map((e) => e.cell), smoke);
      toCalls = field(club, calls.map((e) => e.cell), smoke);
      toFirst = field(club, smoke[first.cell] ? [] : [first.cell], smoke);
      toDown = field(club, kitchen.length ? [kitchen[Math.floor(kitchen.length * 0.8)]] : [], smoke);
    }
    for (const e of club.exits) {
      if (smoke[e.cell]) continue;
      if (e.id === f.locked) { for (const g of [habit, down]) { wise[e.cell] += g[e.cell]; g[e.cell] = 0; } continue; }
      let room = 1.3 * e.width;
      for (const g of people) { const go = Math.min(room, g[e.cell]); g[e.cell] -= go; room -= go; out += go; if (go > 0.02) lastOut = t + 1; }
    }
    const moves: [Float32Array, number, number][] = [];
    for (const g of people) {
      for (const c of floor) {
        if (g[c] < 1e-4) continue;
        let d = g === follow ? (toCalls[c] >= 0 ? toCalls : toOpen) : g === habit ? (toFirst[c] >= 0 ? toFirst : toAny) : g === down ? toDown : toOpen;
        if (g === follow && toCalls[c] === 0 && toOpen[c] !== 0) d = toOpen;
        if (d[c] <= 0) continue;
        let to = -1; const x = c % COLS;
        for (const m of [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) if (m >= 0 && m < n && d[m] >= 0 && d[m] < d[c] && (to < 0 || crowd(m) < crowd(to))) to = m;
        if (to >= 0) moves.push([g, c, to]);
      }
    }
    const asked = moves.map(([g, a]) => g[a] * 0.65);
    moves.forEach(([g, a, b], i) => {
      const go = Math.max(0, Math.min(asked[i], 14 - crowd(b), squares[a] === 'T' || squares[b] === 'T' ? 1.2 : 99, g[a]));
      g[a] -= go; g[b] += go;
    });
    if (onFrame) { const sum = new Float32Array(n); for (const c of floor) sum[c] = crowd(c); onFrame(t, { smoke: order.slice(0, taken), people: sum, trapped: caught, out, calling }); }
    if (inside() < 0.5) break;
  }
  const left = inside();
  let leftBack = 0; for (const c of floor) if (back[c]) leftBack += crowd(c);
  if (left >= 0.5) lastOut = LIMIT;
  return { trapped: caught + left, smoke: caught, left, trappedBack: caughtBack + leftBack, lastOut, out };
}
