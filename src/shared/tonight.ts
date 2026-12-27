import { burn, clubOf, COLS, headcount, makeRng, randomFire, type Fire, type Plan } from './burn';
import { trapAt } from './hunt';

/**
 * "What if a fire started now?"
 * The cameras give two things: how many people stand on each square, and which door is blocked.
 * The same bank of fires is burned with that crowd again and again through the night.
 */
export const BANK = 240;
export const ALERT_AT = 0.1;

export function fireBank(plan: Plan, count = BANK, seed = 2027): Fire[] {
  const rng = makeRng(seed); const club = clubOf(plan);
  return Array.from({ length: count }, () => ({ ...randomFire(rng, club), locked: null, dead: null }));
}
export interface Now { people: number; traps: number; share: number; worst: Fire; worstTrapped: number }
export function burnNow(plan: Plan, blocked: string | null, bank: readonly Fire[]): Now {
  const club = clubOf(plan); const at = trapAt(club);
  let traps = 0; let worst = bank[0]; let worstTrapped = -1;
  for (const f0 of bank) {
    const f = blocked ? { ...f0, locked: blocked } : f0;
    const k = burn(club, f, 'boxes').trapped;
    if (k >= at) traps++;
    if (k > worstTrapped) { worstTrapped = k; worst = f; }
  }
  return { people: Math.round(headcount(plan)), traps, share: traps / bank.length, worst, worstTrapped };
}
/** Puts floor positions in metres (centre of the club is 0,0) onto the squares of the plan. The club hall is rows 3 to 9. */
export function crowdFrom(points: readonly { x: number; z: number }[], plan: Plan): number[] {
  const out = new Array<number>(COLS * COLS).fill(0);
  for (const p of points) {
    const c = Math.max(0, Math.min(9, Math.floor((p.x + 10) / 2))); const r = Math.max(0, Math.min(6, Math.floor((p.z + 7) / 2))) + 3;
    let cell = r * COLS + c;
    if (plan.squares[cell] !== '.') cell = [...plan.squares].reduce((b, q, i) => (q === '.' && Math.hypot((i % COLS) - c, Math.floor(i / COLS) - r) < Math.hypot((b % COLS) - c, Math.floor(b / COLS) - r) ? i : b), 44);
    out[cell]++;
  }
  return out;
}
