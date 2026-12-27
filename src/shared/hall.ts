export type HallCell = 'floor' | 'bar' | 'stage' | 'wall';
export type HallSide = 'north' | 'south' | 'west' | 'east';

export interface HallExit {
  id: string;
  name: string;
  /** Grid index: row * cols + col */
  cell: number;
  side: HallSide;
  /** Clear door width in metres */
  width: number;
}

export interface HallSafePlace {
  id: string;
  name: string;
  cell: number;
}

export interface HallBlockedDoor {
  id: string;
  name: string;
  label: string;
  /** Walkable hall cell directly in front of the locked store-room door */
  cell: number;
  /** Wall cell behind the door */
  wallCell: number;
  side: HallSide;
}

export interface Hall {
  name: string;
  cols: number;
  rows: number;
  cells: HallCell[];
  exits: HallExit[];
  safePlaces: HallSafePlace[];
  blockedDoor: HallBlockedDoor;
}

export type HallRoute =
  | {
      kind: 'go';
      exitId: string;
      exitName: string;
      path: number[];
      distanceCells: number;
      steps: number;
    }
  | {
      kind: 'stay';
      message: string;
      alertStaff: true;
      callEmergency: '112';
    };

export interface ExitAssignment {
  byCell: Record<number, HallRoute>;
  splits: Record<number, { exitId: string; count: number }[]>;
  counts: Record<string, number>;
  strandedCells: number[];
  strandedPeople: number;
}

export type ClubLang = 'en' | 'hi';

export const HALL_CELL_METERS = 2.0;

export function cellIndex(col: number, row: number, cols = 10): number {
  return row * cols + col;
}

export function cellCoords(cell: number, cols = 10): { col: number; row: number } {
  return { col: cell % cols, row: Math.floor(cell / cols) };
}

export function isValidCell(cell: unknown, hall: Hall = DEFAULT_HALL): cell is number {
  return typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < hall.cols * hall.rows;
}

export function isWalkable(cell: number, hall: Hall = DEFAULT_HALL): boolean {
  return isValidCell(cell, hall) && hall.cells[cell] === 'floor';
}

function buildDefaultCells(): HallCell[] {
  const cols = 10;
  const rows = 7;
  const cells: HallCell[] = Array.from({ length: cols * rows }, () => 'floor');

  // North wall corners: DJ equipment booth (0,0) and locked Store room (9,0)
  cells[cellIndex(0, 0, cols)] = 'wall';
  cells[cellIndex(9, 0, cols)] = 'wall';

  // Stage along the north long side: (2,0) .. (7,0)
  for (let c = 2; c <= 7; c++) {
    cells[cellIndex(c, 0, cols)] = 'stage';
  }

  // Long bar along the south long side: (2,6) .. (6,6)
  for (let c = 2; c <= 6; c++) {
    cells[cellIndex(c, 6, cols)] = 'bar';
  }

  return cells;
}

/**
 * Invented 'Demo club' on a 10 x 7 grid (20 m x 14 m).
 * Stage on the north long side, bar on the south long side, open dance floor in the middle,
 * lounge tables on the west and east sides, four real exits, and a locked store room marked 'No way out'.
 */
export const DEFAULT_HALL: Hall = {
  name: 'Demo club',
  cols: 10,
  rows: 7,
  cells: buildDefaultCells(),
  exits: [
    { id: 'main', name: 'Main door', cell: cellIndex(9, 3, 10), side: 'east', width: 1.6 },
    { id: 'kitchen', name: 'Kitchen side door', cell: cellIndex(0, 6, 10), side: 'west', width: 1.0 },
    { id: 'garden', name: 'Garden door', cell: cellIndex(0, 3, 10), side: 'west', width: 1.6 },
    { id: 'terrace', name: 'Terrace door', cell: cellIndex(8, 6, 10), side: 'south', width: 1.2 },
  ],
  safePlaces: [
    { id: 'T1', name: 'Table 1', cell: cellIndex(1, 1, 10) },
    { id: 'T2', name: 'Table 2', cell: cellIndex(1, 2, 10) },
    { id: 'T3', name: 'Table 3', cell: cellIndex(1, 4, 10) },
    { id: 'T4', name: 'Table 4', cell: cellIndex(1, 5, 10) },
    { id: 'T5', name: 'Table 5', cell: cellIndex(8, 1, 10) },
    { id: 'T6', name: 'Table 6', cell: cellIndex(8, 2, 10) },
    { id: 'T7', name: 'Table 7', cell: cellIndex(8, 4, 10) },
    { id: 'T8', name: 'Table 8', cell: cellIndex(8, 5, 10) },
  ],
  blockedDoor: {
    id: 'store',
    name: 'Store room',
    label: 'No way out',
    cell: cellIndex(9, 1, 10),
    wallCell: cellIndex(9, 0, 10),
    side: 'north',
  },
};

const STAY_ROUTE: HallRoute = {
  kind: 'stay',
  message: 'No clear exit is reachable from here. Stay low, alert staff, and call 112.',
  alertStaff: true,
  callEmergency: '112',
};

function neighbors4(cell: number, hall: Hall): number[] {
  const { col, row } = cellCoords(cell, hall.cols);
  const out: number[] = [];
  if (row > 0) out.push(cell - hall.cols);
  if (row + 1 < hall.rows) out.push(cell + hall.cols);
  if (col > 0) out.push(cell - 1);
  if (col + 1 < hall.cols) out.push(cell + 1);
  return out;
}

export function gridStepsFromCells(distanceCells: number): number {
  return Math.max(2, Math.round(distanceCells * 2.8));
}

/**
 * Computes BFS distance field and parent pointers from a single exit cell backwards across all
 * walkable, smoke-free cells. Used by hallRoute, assignExits, and the crowd flow field.
 */
export function buildExitField(
  exit: HallExit,
  smokeSet: ReadonlySet<number>,
  hall: Hall = DEFAULT_HALL,
): { dist: Int16Array; nextTowardExit: Int16Array } {
  const total = hall.cols * hall.rows;
  const dist = new Int16Array(total).fill(-1);
  const nextTowardExit = new Int16Array(total).fill(-1);

  if (!isWalkable(exit.cell, hall) || smokeSet.has(exit.cell)) {
    return { dist, nextTowardExit };
  }

  const queue: number[] = [exit.cell];
  dist[exit.cell] = 0;
  nextTowardExit[exit.cell] = exit.cell;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const nextDist = dist[cur] + 1;
    for (const nb of neighbors4(cur, hall)) {
      if (dist[nb] !== -1) continue;
      if (hall.cells[nb] !== 'floor') continue;
      if (smokeSet.has(nb)) continue;
      dist[nb] = nextDist;
      nextTowardExit[nb] = cur;
      queue.push(nb);
    }
  }

  return { dist, nextTowardExit };
}

function reconstructPath(start: number, exitCell: number, nextTowardExit: Int16Array, maxLen: number): number[] {
  const path: number[] = [start];
  let cur = start;
  let guard = 0;
  while (cur !== exitCell && guard++ < maxLen) {
    const nxt = nextTowardExit[cur];
    if (nxt < 0 || nxt === cur) break;
    path.push(nxt);
    cur = nxt;
  }
  return path;
}

/**
 * Pure breadth-first search from `cell` to the nearest open, clear exit.
 * Never enters smoke, never crosses bar/stage/wall, and never uses a closed exit or the store room.
 */
export function hallRoute(
  cell: number,
  smoke: Iterable<number>,
  closedExits: Iterable<string>,
  hall: Hall = DEFAULT_HALL,
): HallRoute {
  const smokeSet = new Set<number>(smoke);
  const closedSet = new Set<string>(closedExits);

  if (!isWalkable(cell, hall) || smokeSet.has(cell)) {
    return { ...STAY_ROUTE };
  }

  const openExits = hall.exits.filter(
    (e) => !closedSet.has(e.id) && isWalkable(e.cell, hall) && !smokeSet.has(e.cell),
  );
  if (openExits.length === 0) return { ...STAY_ROUTE };

  const exitByCell = new Map<number, HallExit>();
  for (const e of openExits) exitByCell.set(e.cell, e);

  const total = hall.cols * hall.rows;
  const visited = new Uint8Array(total);
  const parent = new Int16Array(total).fill(-1);
  const queue: number[] = [cell];
  visited[cell] = 1;

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const hit = exitByCell.get(cur);
    if (hit) {
      const path: number[] = [];
      let p = cur;
      while (p !== -1) {
        path.push(p);
        p = parent[p];
      }
      path.reverse();
      const distanceCells = path.length - 1;
      return {
        kind: 'go',
        exitId: hit.id,
        exitName: hit.name,
        path,
        distanceCells,
        steps: gridStepsFromCells(distanceCells),
      };
    }

    for (const nb of neighbors4(cur, hall)) {
      if (visited[nb]) continue;
      if (hall.cells[nb] !== 'floor') continue;
      if (smokeSet.has(nb)) continue;
      visited[nb] = 1;
      parent[nb] = cur;
      queue.push(nb);
    }
  }

  return { ...STAY_ROUTE };
}

/**
 * Shares people across open reachable exits by `distance + expectedQueue` (people already sent / exit width),
 * so everyone does not crowd a single door. Never crosses smoke or uses closed exits.
 * If no exit is reachable for a cell, returns `kind: 'stay'` with staff and 112 notice.
 */
export function assignExits(
  peoplePerCell: ReadonlyMap<number, number> | Record<number, number>,
  smoke: Iterable<number>,
  closedExits: Iterable<string>,
  hall: Hall = DEFAULT_HALL,
): ExitAssignment {
  const smokeSet = new Set<number>(smoke);
  const closedSet = new Set<string>(closedExits);

  const entries: [number, number][] = [];
  if (peoplePerCell instanceof Map) {
    for (const [k, v] of peoplePerCell.entries()) {
      if (v > 0) entries.push([k, Math.floor(v)]);
    }
  } else {
    for (const [k, v] of Object.entries(peoplePerCell)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && v > 0) entries.push([idx, Math.floor(v)]);
    }
  }

  const openExits = hall.exits.filter(
    (e) => !closedSet.has(e.id) && isWalkable(e.cell, hall) && !smokeSet.has(e.cell),
  );

  const fields = new Map<string, { exit: HallExit; dist: Int16Array; nextTowardExit: Int16Array }>();
  const counts: Record<string, number> = {};
  for (const e of hall.exits) counts[e.id] = 0;
  for (const e of openExits) {
    const f = buildExitField(e, smokeSet, hall);
    fields.set(e.id, { exit: e, ...f });
  }

  // Sort cells closest to any open exit first so people standing by an exit claim it first
  const cellMinDist = (cell: number): number => {
    if (!isWalkable(cell, hall) || smokeSet.has(cell)) return 1e9;
    let best = 1e9;
    for (const { dist } of fields.values()) {
      const d = dist[cell];
      if (d >= 0 && d < best) best = d;
    }
    return best;
  };
  entries.sort((a, b) => cellMinDist(a[0]) - cellMinDist(b[0]) || a[0] - b[0]);

  const byCell: Record<number, HallRoute> = {};
  const splits: Record<number, { exitId: string; count: number }[]> = {};
  const strandedCells: number[] = [];
  let strandedPeople = 0;
  const maxLen = hall.cols * hall.rows;

  for (const [cell, count] of entries) {
    if (!isWalkable(cell, hall) || smokeSet.has(cell)) {
      byCell[cell] = { ...STAY_ROUTE };
      strandedCells.push(cell);
      strandedPeople += count;
      continue;
    }

    const reachable: { exit: HallExit; dist: number; nextTowardExit: Int16Array }[] = [];
    for (const { exit, dist, nextTowardExit } of fields.values()) {
      const d = dist[cell];
      if (d >= 0) reachable.push({ exit, dist: d, nextTowardExit });
    }

    if (reachable.length === 0) {
      byCell[cell] = { ...STAY_ROUTE };
      strandedCells.push(cell);
      strandedPeople += count;
      continue;
    }

    const cellCounts = new Map<string, number>();
    let bestFirstExit = reachable[0];
    let bestFirstCount = -1;

    for (let p = 0; p < count; p++) {
      let chosen = reachable[0];
      let bestCost = Infinity;
      for (const cand of reachable) {
        const distanceMeters = cand.dist * HALL_CELL_METERS;
        const expectedQueue = counts[cand.exit.id] / Math.max(0.4, cand.exit.width);
        const cost = distanceMeters + expectedQueue;
        if (cost < bestCost - 1e-9 || (Math.abs(cost - bestCost) <= 1e-9 && cand.dist < chosen.dist)) {
          bestCost = cost;
          chosen = cand;
        }
      }
      counts[chosen.exit.id] += 1;
      const nextCnt = (cellCounts.get(chosen.exit.id) ?? 0) + 1;
      cellCounts.set(chosen.exit.id, nextCnt);
      if (nextCnt > bestFirstCount) {
        bestFirstCount = nextCnt;
        bestFirstExit = chosen;
      }
    }

    splits[cell] = [...cellCounts.entries()].map(([exitId, c]) => ({ exitId, count: c }));
    const path = reconstructPath(cell, bestFirstExit.exit.cell, bestFirstExit.nextTowardExit, maxLen);
    byCell[cell] = {
      kind: 'go',
      exitId: bestFirstExit.exit.id,
      exitName: bestFirstExit.exit.name,
      path,
      distanceCells: bestFirstExit.dist,
      steps: gridStepsFromCells(bestFirstExit.dist),
    };
  }

  return { byCell, splits, counts, strandedCells, strandedPeople };
}

/**
 * Computes relative direction from a table cell assuming the guest is facing the stage (north, row 0).
 */
export function describeDirectionFromStage(
  fromCell: number,
  toCell: number,
  hall: Hall = DEFAULT_HALL,
): { en: string; hi: string } {
  const from = cellCoords(fromCell, hall.cols);
  const to = cellCoords(toCell, hall.cols);
  const dx = to.col - from.col; // negative = left (west), positive = right (east)
  const dy = to.row - from.row; // negative = ahead toward stage (north), positive = behind (south)

  const ahead = dy < 0;
  const behind = dy > 0;
  const left = dx < 0;
  const right = dx > 0;

  if (ahead && left) return { en: 'ahead on your left', hi: 'आगे आपकी बाईं ओर' };
  if (ahead && right) return { en: 'ahead on your right', hi: 'आगे आपकी दाईं ओर' };
  if (behind && left) return { en: 'behind you on the left', hi: 'आपके पीछे बाईं ओर' };
  if (behind && right) return { en: 'behind you on the right', hi: 'आपके पीछे दाईं ओर' };
  if (ahead) return { en: 'straight ahead toward the stage', hi: 'सीधे आगे मंच की ओर' };
  if (behind) return { en: 'straight behind you', hi: 'सीधे आपके पीछे' };
  if (left) return { en: 'to your left', hi: 'आपकी बाईं ओर' };
  if (right) return { en: 'to your right', hi: 'आपकी दाईं ओर' };
  return { en: 'right next to you', hi: 'बिल्कुल आपके पास' };
}

const EXIT_NAME_HI: Record<string, string> = {
  main: 'मुख्य दरवाज़ा',
  kitchen: 'किचन साइड दरवाज़ा',
  garden: 'गार्डन दरवाज़ा',
  terrace: 'टेरेस दरवाज़ा',
};

export function clubExitName(exitId: string, fallbackName: string, lang: ClubLang): string {
  if (lang === 'hi') return EXIT_NAME_HI[exitId] ?? fallbackName;
  return fallbackName;
}

/**
 * Formats a clear spoken and written route from a guest's table facing the stage.
 */
export function describeClubRoute(
  fromCell: number,
  route: HallRoute,
  lang: ClubLang = 'en',
  hall: Hall = DEFAULT_HALL,
): { headline: string; body: string; spoken: string } {
  if (route.kind === 'stay') {
    if (lang === 'hi') {
      return {
        headline: 'यहाँ से कोई खुला रास्ता नहीं',
        body: 'झुके रहें। स्टाफ को बुलाएँ और 112 पर कॉल करें।',
        spoken: 'आग। यहाँ से कोई साफ़ निकास नहीं है। नीचे झुके रहें। स्टाफ को बुलाएँ और 112 पर कॉल करें।',
      };
    }
    return {
      headline: 'No clear exit from here',
      body: 'Stay low. Alert staff and call 112.',
      spoken: 'Fire. No clear exit is reachable from here. Stay low. Alert staff and call 112.',
    };
  }

  const exitObj = hall.exits.find((e) => e.id === route.exitId);
  const targetCell = exitObj ? exitObj.cell : route.path[route.path.length - 1];
  const rel = describeDirectionFromStage(fromCell, targetCell, hall);
  const name = clubExitName(route.exitId, route.exitName, lang);

  if (lang === 'hi') {
    const body = `मंच की ओर मुँह होने पर यह ${rel.hi} है, करीब ${route.steps} कदम। "यहाँ से बाहर निकलें" की आवाज़ का पीछा करें।`;
    return {
      headline: name,
      body,
      spoken: `आग। अभी बाहर निकलें। ${name}। ${body}`,
    };
  }

  const body = `Facing the stage, it is ${rel.en}, ${route.steps} steps. Follow the voice that says exit here.`;
  return {
    headline: name,
    body,
    spoken: `Fire. Leave now. ${name}. It is ${rel.en}, ${route.steps} steps. Follow the voice that says exit here.`,
  };
}

export function generalClubAlarmCopy(lang: ClubLang): { headline: string; body: string; spoken: string } {
  if (lang === 'hi') {
    return {
      headline: 'हरे निकास की ओर जाएँ',
      body: '"यहाँ से बाहर निकलें" बोलने वाली आवाज़ का पीछा करें। यह फ़ोन आपकी जगह ट्रैक नहीं करता।',
      spoken: 'आग। अभी बाहर निकलें। यहाँ से बाहर निकलें बोलने वाली आवाज़ का पीछा करें।',
    };
  }
  return {
    headline: 'Walk to a green exit',
    body: 'Follow the voice that says exit here. This phone does not track where you are.',
    spoken: 'Fire. Leave now. Follow the voice that says exit here.',
  };
}
