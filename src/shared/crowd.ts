import {
  DEFAULT_HALL,
  HALL_CELL_METERS,
  assignExits,
  buildExitField,
  cellCoords,
  cellIndex,
  hallRoute,
  type Hall,
  type HallExit,
} from './hall';

export type CrowdMode = 'without' | 'with';
export type AgentRole = 'blind' | 'staff' | 'guest';

export interface CrowdAgent {
  id: number;
  role: AgentRole;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  maxSpeed: number;
  walkDistance: number;
  targetExitId: string | null;
  preferMain: boolean;
  exitedAt: number | null;
  /** Visual variety seeded identically across both runs */
  shirtIndex: number;
  hairIndex: number;
  bodyWidth: number;
  heightScale: number;
  phase: number;
  /** Seeded 0..1 roll used against compliance in 'with' mode */
  followRoll: number;
  /** Spawned at a lounge table (used during the 4 s party before the fire) */
  atTable: boolean;
  /** True while waiting in queue near a door */
  queued: boolean;
}

export interface CrowdSnapshot {
  mode: CrowdMode;
  time: number;
  smoke: number[];
  closedExits: string[];
  total: number;
  outCount: number;
  allOutAt: number | null;
  queues: Record<string, number>;
  exitedByDoor: Record<string, number>;
  agents: CrowdAgent[];
}

export interface CrowdSimulation {
  hall: Hall;
  mode: CrowdMode;
  compliance: number;
  seed: number;
  time: number;
  smoke: number[];
  closedExits: string[];
  agents: CrowdAgent[];
  doorCooldown: Record<string, number>;
  exitedByDoor: Record<string, number>;
  allOutAt: number | null;
  lastSmokeKey: string;
  fields: Map<string, { exit: HallExit; dist: Int16Array; nextTowardExit: Int16Array }>;
}

/**
 * Shared fire/smoke timeline for the club demo comparison:
 * - t = 0 s: fire starts near stage right (cells (6,1) and (7,1))
 * - t = 12 s: smoke fills the Main door approach and Main door itself ((8,2), (9,2), (9,3))
 */
export function clubDemoSmokeAt(timeSec: number, hall: Hall = DEFAULT_HALL): number[] {
  const c = hall.cols;
  if (timeSec < 0) return [];
  if (timeSec < 12) {
    return [cellIndex(6, 1, c), cellIndex(7, 1, c)];
  }
  return [
    cellIndex(6, 1, c),
    cellIndex(7, 1, c),
    cellIndex(9, 2, c),
    cellIndex(9, 3, c),
  ];
}

export function cellToWorld(cell: number, hall: Hall = DEFAULT_HALL): { x: number; z: number } {
  const { col, row } = cellCoords(cell, hall.cols);
  const halfW = (hall.cols * HALL_CELL_METERS) / 2;
  const halfD = (hall.rows * HALL_CELL_METERS) / 2;
  return {
    x: (col + 0.5) * HALL_CELL_METERS - halfW,
    z: (row + 0.5) * HALL_CELL_METERS - halfD,
  };
}

export function worldToCell(x: number, z: number, hall: Hall = DEFAULT_HALL): number {
  const halfW = (hall.cols * HALL_CELL_METERS) / 2;
  const halfD = (hall.rows * HALL_CELL_METERS) / 2;
  const col = Math.max(0, Math.min(hall.cols - 1, Math.floor((x + halfW) / HALL_CELL_METERS)));
  const row = Math.max(0, Math.min(hall.rows - 1, Math.floor((z + halfD) / HALL_CELL_METERS)));
  return cellIndex(col, row, hall.cols);
}

export function exitDoorPoint(exit: HallExit, hall: Hall = DEFAULT_HALL): { x: number; z: number } {
  const center = cellToWorld(exit.cell, hall);
  const edge = HALL_CELL_METERS * 0.46;
  if (exit.side === 'east') return { x: center.x + edge, z: center.z };
  if (exit.side === 'west') return { x: center.x - edge, z: center.z };
  if (exit.side === 'south') return { x: center.x, z: center.z + edge };
  return { x: center.x, z: center.z - edge };
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * Generates an identical seeded set of club guests (default 80 people):
 * - Agent 0: blind guest seated at Table 7 (east lounge, facing stage)
 * - Agent 1: staff member near the bar aisle
 * - Agents 2..N-1: dancing on the central floor, seated at lounge tables, and standing by the bar
 */
export function createSeededPopulation(
  count = 80,
  seed = 202604,
  hall: Hall = DEFAULT_HALL,
): CrowdAgent[] {
  const rng = makeRng(seed);
  const agents: CrowdAgent[] = [];
  const halfW = (hall.cols * HALL_CELL_METERS) / 2;
  const halfD = (hall.rows * HALL_CELL_METERS) / 2;
  const initialSmoke = new Set(clubDemoSmokeAt(0, hall));

  // Agent 0: blind guest at Table 7 (8, 4) — facing stage (north, yaw = PI)
  const blindPos = cellToWorld(cellIndex(8, 4, hall.cols), hall);
  agents.push({
    id: 0,
    role: 'blind',
    x: blindPos.x - 0.18,
    z: blindPos.z + 0.15,
    vx: 0,
    vz: 0,
    yaw: Math.PI,
    maxSpeed: 1.18,
    walkDistance: 0,
    targetExitId: null,
    preferMain: true,
    exitedAt: null,
    shirtIndex: 0,
    hairIndex: 0,
    bodyWidth: 0.96,
    heightScale: 1.0,
    phase: 0,
    followRoll: 0,
    atTable: true,
    queued: false,
  });

  // Agent 1: staff member near bar / terrace aisle (7, 5)
  const staffPos = cellToWorld(cellIndex(7, 5, hall.cols), hall);
  agents.push({
    id: 1,
    role: 'staff',
    x: staffPos.x,
    z: staffPos.z,
    vx: 0,
    vz: 0,
    yaw: Math.PI,
    maxSpeed: 1.42,
    walkDistance: 0,
    targetExitId: null,
    preferMain: false,
    exitedAt: null,
    shirtIndex: 1,
    hairIndex: 1,
    bodyWidth: 1.06,
    heightScale: 1.02,
    phase: 0.7,
    followRoll: 0,
    atTable: false,
    queued: false,
  });

  // Build weighted spawn zones: central dance floor, lounge tables, bar front
  const danceCells: number[] = [];
  for (let r = 1; r <= 4; r++) {
    for (let c = 2; c <= 7; c++) {
      const idx = cellIndex(c, r, hall.cols);
      if (!initialSmoke.has(idx) && hall.cells[idx] === 'floor') danceCells.push(idx);
    }
  }
  const barFrontCells = [2, 3, 4, 5, 6].map((c) => cellIndex(c, 5, hall.cols));
  const tableCells = hall.safePlaces.map((p) => p.cell).filter((c) => !initialSmoke.has(c));

  for (let i = agents.length; i < count; i++) {
    const r = rng();
    const pool = r < 0.62 ? danceCells : r < 0.84 ? tableCells : barFrontCells;
    const cell = pool[Math.floor(rng() * pool.length)];
    const center = cellToWorld(cell, hall);
    // Jitter within cell while staying inside walkable hall bounds
    let x = center.x + (rng() - 0.5) * 1.45;
    let z = center.z + (rng() - 0.5) * 1.45;
    x = Math.max(-halfW + 0.55, Math.min(halfW - 0.55, x));
    z = Math.max(-halfD + 0.55, Math.min(halfD - 0.55, z));

    // Push slightly apart from existing agents so initial spawn is clean
    for (let tries = 0; tries < 6; tries++) {
      let overlap = false;
      for (const other of agents) {
        const dx = x - other.x;
        const dz = z - other.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.52 && d > 0.0001) {
          x += (dx / d) * (0.54 - d);
          z += (dz / d) * (0.54 - d);
          overlap = true;
        }
      }
      if (!overlap) break;
    }

    const atTable = r >= 0.62 && r < 0.84;
    const maxSpeed = 1.15 + rng() * 0.42; // 1.15 .. 1.57 m/s realistic brisk walk
    const preferMain = rng() < 0.75; // 75% head for the Main door they entered by in 'without' mode
    const shirtIndex = Math.floor(rng() * 8);
    const heightScale = 0.92 + rng() * 0.16;
    const phase = rng() * Math.PI * 2;
    const hairIndex = Math.floor(rng() * 6);
    const bodyWidth = 0.88 + rng() * 0.28;
    const followRoll = rng();
    agents.push({
      id: i,
      role: 'guest',
      x,
      z,
      vx: 0,
      vz: 0,
      yaw: Math.PI + (rng() - 0.5) * 0.7, // mostly facing the stage (north)
      maxSpeed,
      walkDistance: 0,
      targetExitId: null,
      preferMain,
      exitedAt: null,
      shirtIndex,
      hairIndex,
      bodyWidth,
      heightScale,
      phase,
      followRoll,
      atTable,
      queued: false,
    });
  }

  return agents;
}

function rebuildFieldsAndTargets(sim: CrowdSimulation): void {
  const smokeSet = new Set(sim.smoke);
  const closedSet = new Set(sim.closedExits);

  sim.fields.clear();
  for (const exit of sim.hall.exits) {
    if (closedSet.has(exit.id) || smokeSet.has(exit.cell)) continue;
    sim.fields.set(exit.id, { exit, ...buildExitField(exit, smokeSet, sim.hall) });
  }

  const openExitIds = [...sim.fields.keys()];
  const mainOpen = sim.fields.has('main');

  const assignWithoutRule = (a: CrowdAgent) => {
    let cell = worldToCell(a.x, a.z, sim.hall);
    if (smokeSet.has(cell) || sim.hall.cells[cell] !== 'floor') {
      cell = nearestClearFloorCell(a.x, a.z, smokeSet, sim.hall);
    }
    if (a.preferMain && mainOpen) {
      const mf = sim.fields.get('main');
      if (mf && mf.dist[cell] >= 0) {
        a.targetExitId = 'main';
        return;
      }
    }
    const nearest = hallRoute(cell, sim.smoke, sim.closedExits, sim.hall);
    if (nearest.kind === 'go') {
      a.targetExitId = nearest.exitId;
    } else if (openExitIds.length > 0) {
      a.targetExitId = openExitIds[0];
    } else {
      a.targetExitId = null;
    }
  };

  if (sim.mode === 'with') {
    // Fraction `sim.compliance` follow SoundHalo's balanced exit sound;
    // the rest behave identically to the 'without' run.
    const peopleByCell = new Map<number, CrowdAgent[]>();
    const countsByCell = new Map<number, number>();
    for (const a of sim.agents) {
      if (a.exitedAt !== null) continue;
      const follows =
        a.role === 'blind' || a.role === 'staff'
          ? sim.compliance > 0
          : a.followRoll < sim.compliance;
      if (!follows) {
        assignWithoutRule(a);
        continue;
      }
      let cell = worldToCell(a.x, a.z, sim.hall);
      if (smokeSet.has(cell) || sim.hall.cells[cell] !== 'floor') {
        cell = nearestClearFloorCell(a.x, a.z, smokeSet, sim.hall);
      }
      const list = peopleByCell.get(cell) ?? [];
      list.push(a);
      peopleByCell.set(cell, list);
      countsByCell.set(cell, (countsByCell.get(cell) ?? 0) + 1);
    }

    const assigned = assignExits(countsByCell, sim.smoke, sim.closedExits, sim.hall);
    for (const [cell, list] of peopleByCell.entries()) {
      const split = assigned.splits[cell];
      if (!split || split.length === 0) {
        for (const a of list) a.targetExitId = null;
        continue;
      }
      let cursor = 0;
      for (const part of split) {
        for (let k = 0; k < part.count && cursor < list.length; k++) {
          list[cursor++].targetExitId = part.exitId;
        }
      }
      while (cursor < list.length) {
        list[cursor++].targetExitId = split[0].exitId;
      }
    }
    return;
  }

  // 'without' SoundHalo: 75% head for the Main door they came in by (until Main door is smoky/closed),
  // 25% pick the nearest open exit without load balancing.
  for (const a of sim.agents) {
    if (a.exitedAt !== null) continue;
    assignWithoutRule(a);
  }
}

function nearestClearFloorCell(x: number, z: number, smokeSet: ReadonlySet<number>, hall: Hall): number {
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < hall.cells.length; i++) {
    if (hall.cells[i] !== 'floor' || smokeSet.has(i)) continue;
    const p = cellToWorld(i, hall);
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return best;
}

export function createCrowdSimulation(
  mode: CrowdMode,
  opts?: { count?: number; seed?: number; hall?: Hall; closedExits?: string[]; compliance?: number },
): CrowdSimulation {
  const hall = opts?.hall ?? DEFAULT_HALL;
  const seed = opts?.seed ?? 202604;
  const count = opts?.count ?? 80;
  const closedExits = [...(opts?.closedExits ?? [])];
  const compliance = Math.max(0, Math.min(1, opts?.compliance ?? 1));
  const smoke = clubDemoSmokeAt(0, hall);

  const doorCooldown: Record<string, number> = {};
  const exitedByDoor: Record<string, number> = {};
  for (const e of hall.exits) {
    doorCooldown[e.id] = 0;
    exitedByDoor[e.id] = 0;
  }

  const sim: CrowdSimulation = {
    hall,
    mode,
    compliance,
    seed,
    time: 0,
    smoke,
    closedExits,
    agents: createSeededPopulation(count, seed, hall),
    doorCooldown,
    exitedByDoor,
    allOutAt: null,
    lastSmokeKey: `${smoke.join(',')}|${closedExits.join(',')}`,
    fields: new Map(),
  };

  rebuildFieldsAndTargets(sim);
  return sim;
}

function resolveObstacleCollision(
  a: CrowdAgent,
  smokeSet: ReadonlySet<number>,
  hall: Hall,
): void {
  const halfW = (hall.cols * HALL_CELL_METERS) / 2;
  const halfD = (hall.rows * HALL_CELL_METERS) / 2;
  const margin = 0.32;

  a.x = Math.max(-halfW + margin, Math.min(halfW - margin, a.x));
  a.z = Math.max(-halfD + margin, Math.min(halfD - margin, a.z));

  // Push out of non-walkable cells (stage, bar, wall) and smoke cells
  const cell = worldToCell(a.x, a.z, hall);
  const { col, row } = cellCoords(cell, hall.cols);
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc < 0 || nc >= hall.cols || nr < 0 || nr >= hall.rows) continue;
      const nIdx = cellIndex(nc, nr, hall.cols);
      const blocked = hall.cells[nIdx] !== 'floor' || smokeSet.has(nIdx);
      if (!blocked) continue;

      const center = cellToWorld(nIdx, hall);
      const boxHalf = HALL_CELL_METERS * 0.5;
      const closestX = Math.max(center.x - boxHalf, Math.min(center.x + boxHalf, a.x));
      const closestZ = Math.max(center.z - boxHalf, Math.min(center.z + boxHalf, a.z));
      const dx = a.x - closestX;
      const dz = a.z - closestZ;
      const dist = Math.hypot(dx, dz);
      const radius = smokeSet.has(nIdx) ? 0.34 : 0.3;

      if (dist < radius) {
        if (dist > 0.0001) {
          const push = radius - dist;
          a.x += (dx / dist) * push;
          a.z += (dz / dist) * push;
        } else {
          // Inside newly appeared smoke cell: step smoothly toward nearest clear floor cell
          const clearCell = nearestClearFloorCell(a.x, a.z, smokeSet, hall);
          const cp = cellToWorld(clearCell, hall);
          const cx = cp.x - a.x;
          const cz = cp.z - a.z;
          const cd = Math.hypot(cx, cz);
          if (cd > 0.001) {
            a.x += (cx / cd) * 0.22;
            a.z += (cz / cd) * 0.22;
          }
        }
      }
    }
  }
}

/**
 * Advances the simulation by `dt` seconds using deterministic fixed substeps.
 */
export function stepCrowd(
  sim: CrowdSimulation,
  dt: number,
  customSmoke?: number[],
): void {
  if (dt <= 0) return;
  const subStep = 0.05;
  let remaining = dt;

  while (remaining > 1e-6) {
    const h = Math.min(subStep, remaining);
    remaining -= h;
    sim.time += h;

    const nextSmoke = customSmoke ?? clubDemoSmokeAt(sim.time, sim.hall);
    const smokeKey = `${nextSmoke.join(',')}|${sim.closedExits.join(',')}`;
    if (smokeKey !== sim.lastSmokeKey) {
      sim.smoke = [...nextSmoke];
      sim.lastSmokeKey = smokeKey;
      rebuildFieldsAndTargets(sim);
    }

    const smokeSet = new Set(sim.smoke);

    // Decrement exit door throughput cooldowns
    for (const exit of sim.hall.exits) {
      sim.doorCooldown[exit.id] = Math.max(0, (sim.doorCooldown[exit.id] ?? 0) - h);
    }

    const active: CrowdAgent[] = [];
    for (const a of sim.agents) {
      if (a.exitedAt === null) active.push(a);
    }

    if (active.length === 0) {
      if (sim.allOutAt === null) sim.allOutAt = sim.time;
      continue;
    }

    // 1) Process door throughput cap: ~1.3 people / sec / metre of door width
    for (const exit of sim.hall.exits) {
      const field = sim.fields.get(exit.id);
      if (!field) continue;
      if ((sim.doorCooldown[exit.id] ?? 0) > 0) continue;

      const dp = exitDoorPoint(exit, sim.hall);
      let bestAgent: CrowdAgent | null = null;
      let bestDist = 1.25;

      for (const a of active) {
        if (a.targetExitId !== exit.id) continue;
        const d = Math.hypot(a.x - dp.x, a.z - dp.z);
        if (d < bestDist) {
          bestDist = d;
          bestAgent = a;
        }
      }

      if (bestAgent) {
        bestAgent.exitedAt = sim.time;
        bestAgent.queued = false;
        bestAgent.vx = 0;
        bestAgent.vz = 0;
        sim.exitedByDoor[exit.id] = (sim.exitedByDoor[exit.id] ?? 0) + 1;
        // 1.3 people / second / metre
        sim.doorCooldown[exit.id] = 1 / (1.3 * exit.width);
      }
    }

    // Refresh active list after exits
    const walking: CrowdAgent[] = [];
    for (const a of active) {
      if (a.exitedAt === null) walking.push(a);
    }

    if (walking.length === 0) {
      if (sim.allOutAt === null) sim.allOutAt = sim.time;
      continue;
    }

    // 2) Social-force velocity update
    const n = walking.length;
    const fx = new Float32Array(n);
    const fz = new Float32Array(n);
    const density = new Float32Array(n);

    // Pairwise separation & local crowd density
    for (let i = 0; i < n; i++) {
      const ai = walking[i];
      for (let j = i + 1; j < n; j++) {
        const aj = walking[j];
        const dx = ai.x - aj.x;
        const dz = ai.z - aj.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1.44) continue; // > 1.2 m
        const d = Math.sqrt(d2);
        density[i] += 1;
        density[j] += 1;
        const personalSpace = 0.64;
        if (d < personalSpace) {
          const nx = d > 0.001 ? dx / d : Math.cos(ai.id * 1.7 + j);
          const nz = d > 0.001 ? dz / d : Math.sin(ai.id * 1.7 + j);
          const strength = ((personalSpace - d) / personalSpace) * 4.2;
          fx[i] += nx * strength;
          fz[i] += nz * strength;
          fx[j] -= nx * strength;
          fz[j] -= nz * strength;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const a = walking[i];
      const field = a.targetExitId ? sim.fields.get(a.targetExitId) : undefined;
      if (!field) {
        a.vx *= 0.8;
        a.vz *= 0.8;
        a.queued = false;
        continue;
      }

      const dp = exitDoorPoint(field.exit, sim.hall);
      const distToDoor = Math.hypot(dp.x - a.x, dp.z - a.z);
      let cell = worldToCell(a.x, a.z, sim.hall);

      // Desired waypoint from BFS flow field (only look 2 steps ahead on straight runs, never cutting corners)
      let goalX = dp.x;
      let goalZ = dp.z;
      if (smokeSet.has(cell) || sim.hall.cells[cell] !== 'floor') {
        const safeCell = nearestClearFloorCell(a.x, a.z, smokeSet, sim.hall);
        const sp = cellToWorld(safeCell, sim.hall);
        goalX = sp.x;
        goalZ = sp.z;
      } else if (cell !== field.exit.cell) {
        const nxt = field.nextTowardExit[cell];
        if (nxt >= 0 && nxt !== cell) {
          const nxt2 = field.nextTowardExit[nxt];
          const c0 = cellCoords(cell, sim.hall.cols);
          const c2 = nxt2 >= 0 ? cellCoords(nxt2, sim.hall.cols) : null;
          const collinear = c2 !== null && (c0.col === c2.col || c0.row === c2.row);
          if (collinear && nxt2 >= 0 && nxt2 !== nxt) {
            const p1 = cellToWorld(nxt, sim.hall);
            const p2 = cellToWorld(nxt2, sim.hall);
            goalX = p1.x * 0.6 + p2.x * 0.4;
            goalZ = p1.z * 0.6 + p2.z * 0.4;
          } else {
            const p1 = cellToWorld(nxt, sim.hall);
            goalX = p1.x;
            goalZ = p1.z;
          }
        }
      }

      const gx = goalX - a.x;
      const gz = goalZ - a.z;
      const gd = Math.hypot(gx, gz);
      const wishX = gd > 0.001 ? gx / gd : 0;
      const wishZ = gd > 0.001 ? gz / gd : 0;

      // Density-dependent slowdown (crowds move slower when packed tightly)
      const slow = 1 / (1 + 0.24 * Math.max(0, density[i] - 1));
      const targetSpeed = a.maxSpeed * slow;

      const dvx = (wishX * targetSpeed - a.vx) * 4.5 + fx[i];
      const dvz = (wishZ * targetSpeed - a.vz) * 4.5 + fz[i];
      a.vx += dvx * h;
      a.vz += dvz * h;

      const speed = Math.hypot(a.vx, a.vz);
      const cap = a.maxSpeed * 1.15;
      if (speed > cap) {
        a.vx = (a.vx / speed) * cap;
        a.vz = (a.vz / speed) * cap;
      }

      const prevX = a.x;
      const prevZ = a.z;
      a.x += a.vx * h;
      a.z += a.vz * h;
      resolveObstacleCollision(a, smokeSet, sim.hall);

      const moved = Math.hypot(a.x - prevX, a.z - prevZ);
      a.walkDistance += moved;
      a.queued = distToDoor < 3.6 && moved / h < 0.48;

      if (moved > 0.003) {
        const targetYaw = Math.atan2(a.x - prevX, a.z - prevZ);
        let diff = targetYaw - a.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        a.yaw += diff * Math.min(1, h * 9);
      }
    }
  }
}

export function snapshotCrowd(sim: CrowdSimulation): CrowdSnapshot {
  const queues: Record<string, number> = {};
  for (const e of sim.hall.exits) queues[e.id] = 0;

  let outCount = 0;
  for (const a of sim.agents) {
    if (a.exitedAt !== null) {
      outCount++;
      continue;
    }
    if (a.targetExitId && queues[a.targetExitId] !== undefined) {
      const exit = sim.hall.exits.find((e) => e.id === a.targetExitId);
      if (exit) {
        const dp = exitDoorPoint(exit, sim.hall);
        const d = Math.hypot(a.x - dp.x, a.z - dp.z);
        if (d < 4.5 || a.queued) {
          queues[a.targetExitId] += 1;
        }
      }
    }
  }

  return {
    mode: sim.mode,
    time: sim.time,
    smoke: [...sim.smoke],
    closedExits: [...sim.closedExits],
    total: sim.agents.length,
    outCount,
    allOutAt: sim.allOutAt,
    queues,
    exitedByDoor: { ...sim.exitedByDoor },
    agents: sim.agents.map((a) => ({ ...a })),
  };
}

/** Runs a complete simulation until everyone is out or `maxSeconds` elapses. */
export function runFullSimulation(
  mode: CrowdMode,
  opts?: { count?: number; seed?: number; hall?: Hall; maxSeconds?: number; compliance?: number },
): CrowdSnapshot {
  const sim = createCrowdSimulation(mode, opts);
  const maxSeconds = opts?.maxSeconds ?? 180;
  while (sim.allOutAt === null && sim.time < maxSeconds) {
    stepCrowd(sim, 0.25);
  }
  return snapshotCrowd(sim);
}

/** Exact median of a non-empty numeric array. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
