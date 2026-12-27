import { COLS, DEMO, planProblem, ROWS, type Plan, type PlanDoor, type Square } from './burn';
import type { HallSide } from './hall';

/** Three invented clubs to start from. Each one hides a different kind of trap. */
export const PLANS: { id: string; name: string; plan: Plan }[] = [
  { id: 'kitchen', name: 'Kitchen below the hall', plan: DEMO },
  {
    id: 'corner', name: 'Every door on one side',
    plan: {
      squares: ['##########', '.SSSS.....', '..........', '..........', '..........', '.BB.......', '.BB.......', '..........', '..........', '..........'].join(''),
      doors: [
        { id: 'front', name: 'Front door', cell: 97, side: 'south', width: 1.6 },
        { id: 'side', name: 'Side door', cell: 99, side: 'south', width: 1.2 },
      ],
      guests: 90, staff: 0,
    },
  },
  {
    id: 'long', name: 'Long hall, doors at one end',
    plan: {
      squares: ['##########', '##########', '..........', '..........', 'S.........', 'S.........', '..........', '..BBBBB...', '##########', '##########'].join(''),
      doors: [
        { id: 'front', name: 'Front door', cell: 49, side: 'east', width: 1.6 },
        { id: 'side', name: 'Side door', cell: 79, side: 'east', width: 1.0 },
      ],
      guests: 90, staff: 0,
    },
  },
];

/** Outside side of an edge square, or null for a square in the middle. */
export function outside(cell: number): HallSide | null {
  const x = cell % COLS; const y = Math.floor(cell / COLS);
  return x === 0 ? 'west' : x === COLS - 1 ? 'east' : y === 0 ? 'north' : y === ROWS - 1 ? 'south' : null;
}
/** One click of the editor. Painting a wall over a door takes the door away. */
export function paint(plan: Plan, cell: number, tool: Square | 'door'): Plan {
  if (tool === 'door') {
    const side = outside(cell); if (!side) return plan;
    if (plan.doors.some((d) => d.cell === cell)) return { ...plan, doors: plan.doors.filter((d) => d.cell !== cell) };
    if (plan.doors.length >= 8) return plan;
    const q = plan.squares[cell];
    const squares = q === '.' || q === 'K' || q === 'T' ? plan.squares : plan.squares.slice(0, cell) + '.' + plan.squares.slice(cell + 1);
    let n = 1; while (plan.doors.some((d) => d.id === `door-${n}`)) n++;
    const door: PlanDoor = { id: `door-${n}`, name: `Door ${n}`, cell, side, width: 1.2 };
    return { ...plan, squares, doors: [...plan.doors, door] };
  }
  const squares = plan.squares.slice(0, cell) + tool + plan.squares.slice(cell + 1);
  const open = tool === '.' || tool === 'K' || tool === 'T';
  return { ...plan, squares, staff: squares.includes('K') ? plan.staff || 14 : plan.staff, doors: open ? plan.doors : plan.doors.filter((d) => d.cell !== cell) };
}
export { planProblem };
