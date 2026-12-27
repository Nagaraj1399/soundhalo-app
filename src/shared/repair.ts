import { burn, clubOf, COLS, makeRng, randomFire, ROWS, type Fire, type Plan, type PlanDoor } from './burn';
import { hunt, trapAt, type Tried } from './hunt';
import type { HallSide } from './hall';

/** One change an owner can make. No prices: they differ, and we have not measured them. Keeping exits unlocked is the law, so it is not on this list. */
export type Repair =
  | { kind: 'widen'; door: string }
  | { kind: 'door'; door: PlanDoor };
export const WIDER = 0.6;

/** Plain words for the owner. */
export function repairText(r: Repair, plan: Plan): string {
  if (r.kind === 'widen') return `Make the ${(plan.doors.find((d) => d.id === r.door)?.name ?? r.door).toLowerCase()} ${WIDER * 100} cm wider`;
  if (plan.squares[r.door.cell] === 'K') return 'Give the kitchen a second door';
  const { cell, side } = r.door; const flat = side === 'north' || side === 'south';
  const at = flat ? cell % COLS : Math.floor(cell / COLS);
  const where = at < 4 ? (flat ? 'left' : 'top') : at > 5 ? (flat ? 'right' : 'bottom') : 'middle';
  const wall = side === 'north' ? 'top' : side === 'south' ? 'bottom' : side === 'west' ? 'left' : 'right';
  return `Add a door on the ${wall} wall, ${where === 'middle' ? 'in the middle' : `towards the ${where}`}`;
}
export function applyRepairs(plan: Plan, repairs: readonly Repair[]): Plan {
  let p = plan;
  for (const r of repairs) p = { ...p, doors: r.kind === 'door' ? [...p.doors, r.door] : p.doors.map((d) => (d.id === r.door ? { ...d, width: d.width + WIDER } : d)) };
  return p;
}
/** Every repair the search may try. New doors only go into an outside wall. */
export function candidates(plan: Plan): Repair[] {
  const out: Repair[] = plan.doors.filter((d) => d.width < 3).map((d) => ({ kind: 'widen' as const, door: d.id }));
  if (plan.doors.length < 8) [...plan.squares].forEach((q, c) => {
    if (q !== '.' && q !== 'K') return;
    const x = c % COLS; const y = Math.floor(c / COLS);
    const sides: HallSide[] = [];
    if (y === 0) sides.push('north'); if (y === ROWS - 1) sides.push('south'); if (x === 0) sides.push('west'); if (x === COLS - 1) sides.push('east');
    if (!sides.length || plan.doors.some((d) => d.cell === c)) return;
    out.push({ kind: 'door', door: { id: `new-${c}`, name: 'New door', cell: c, side: sides[0], width: 1 } });
  });
  return out;
}

/**
 * The defender. Every repair meets a few of the worst fires, the better quarter meets more, and so on,
 * so most of the time goes to repairs that may win. Yields often, so a page stays alive.
 */
export function* defend(plan: Plan, fires: readonly Fire[]): Generator<number, Repair> {
  const club0 = clubOf(plan);
  const ranked = fires.map((f) => ({ f, c: burn(club0, f, 'boxes').trapped })).sort((a, b) => b.c - a.c).map((x) => x.f);
  let tried = fires.length;
  yield tried;
  let field = candidates(plan).map((repair) => ({ repair, club: clubOf(applyRepairs(plan, [repair])), traps: 0, sum: 0 }));
  let from = 0;
  for (const to of [20, 70, 180, 400]) {
    for (const c of field) {
      const at = trapAt(c.club);
      for (let i = from; i < Math.min(to, ranked.length); i++) { const k = burn(c.club, ranked[i], 'boxes').trapped; c.sum += k; if (k >= at) c.traps++; tried++; }
      yield tried;
    }
    field = field.sort((a, b) => a.traps - b.traps || a.sum - b.sum).slice(0, Math.max(1, Math.ceil(field.length / 4)));
    from = to;
  }
  return field[0].repair;
}

export type Move =
  | { do: 'attack'; round: number; tried: Tried }
  | { do: 'think'; round: number; tried: number }
  | { do: 'repair'; round: number; repair: Repair; plan: Plan };

/**
 * Attacker against defender. The attacker hunts traps in the club as it is. The defender picks one repair.
 * Then the attacker hunts again in the repaired club, with new fires, and so on. It ends with an attack, so the last word is never the defender's.
 */
export function* duel(start: Plan, seed: number, rounds = 3, budget = 1000): Generator<Move, Repair[]> {
  const repairs: Repair[] = []; const seen: Fire[] = [];
  for (let round = 0; ; round++) {
    const plan = applyRepairs(start, repairs);
    const club = clubOf(plan); const at = trapAt(club); let traps = 0;
    for (const tried of hunt(club, budget, seed + round * 101)) { if (tried.result.trapped >= at) traps++; seen.push(tried.fire); yield { do: 'attack', round, tried }; }
    if (round >= rounds || !traps || !candidates(plan).length) return repairs;
    const g = defend(plan, seen.slice(-budget * 2));
    let n = g.next();
    while (!n.done) { yield { do: 'think', round, tried: n.value }; n = g.next(); }
    repairs.push(n.value);
    yield { do: 'repair', round, repair: n.value, plan: applyRepairs(start, repairs) };
  }
}

/** The exam: fires that neither side has used, drawn at random. */
export function exam(plan: Plan, count = 1000, seed = 987654): { traps: number; count: number; trapped: number } {
  const club = clubOf(plan); const rng = makeRng(seed); const at = trapAt(club); let traps = 0; let trapped = 0;
  for (let i = 0; i < count; i++) { const k = burn(club, randomFire(rng, club), 'boxes').trapped; trapped += k; if (k >= at) traps++; }
  return { traps, count, trapped: trapped / count };
}
