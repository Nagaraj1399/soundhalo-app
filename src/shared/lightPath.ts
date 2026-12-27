import { DEFAULT_HALL, assignExits, buildExitField, isWalkable, type Hall } from './hall';
import { cellToWorld, exitDoorPoint } from './crowd';

/**
 * The club's own moving lights draw the way out on the floor.
 * Pure and tested: which route each light walks, and how far its motors must turn to put the light there.
 */
export interface Fixture { id: number; x: number; y: number; z: number }
export interface Aim { pan: number; tilt: number }
export interface Point { x: number; z: number }
export interface LightRoute { exitId: string; points: Point[]; length: number }

/** Common moving heads turn 540 degrees and tip 270. The middle of both points straight down. */
export const PAN_RANGE = 540;
export const TILT_RANGE = 270;
/** The pools move a little faster than a brisk walk, so there is always one ahead of you. */
export const POOL_SPEED = 2.4;

/** Twelve lights on three trusses: an ordinary mid-size club rig. */
export const RIG: Fixture[] = [-4.6, 0, 4.6].flatMap((z, r) =>
  [-7.2, -2.4, 2.4, 7.2].map((x, c) => ({ id: r * 4 + c + 1, x, y: 4.6, z })));

/** The door that looks like a way out and is not. One lamp stays on it in red for the whole alarm. */
export const DEAD_END: Point = { x: cellToWorld(DEFAULT_HALL.blockedDoor.cell).x, z: cellToWorld(DEFAULT_HALL.blockedDoor.cell).z - 0.6 };
export const GUARD: Fixture = [...RIG].sort((a, b) => Math.hypot(a.x - DEAD_END.x, a.z - DEAD_END.z) - Math.hypot(b.x - DEAD_END.x, b.z - DEAD_END.z))[0];
export const GUIDES: Fixture[] = RIG.filter((f) => f.id !== GUARD.id);

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/** Motor angles that put the light on a floor point. Of all the ways to point there, take the shortest turn. */
export function aimAt(f: Fixture, p: Point, from: Aim = { pan: PAN_RANGE / 2, tilt: TILT_RANGE / 2 }): Aim {
  const dx = p.x - f.x;
  const dz = p.z - f.z;
  const lean = deg(Math.atan2(Math.hypot(dx, dz), f.y));
  const turn = deg(Math.atan2(dx, dz));
  let best: Aim | null = null;
  let cost = Infinity;
  for (const flip of [1, -1]) {
    const tilt = TILT_RANGE / 2 + flip * lean;
    if (tilt < 0 || tilt > TILT_RANGE) continue;
    for (let k = -2; k <= 2; k++) {
      const pan = PAN_RANGE / 2 + turn + (flip < 0 ? 180 : 0) + k * 360;
      if (pan < 0 || pan > PAN_RANGE) continue;
      const c = Math.abs(pan - from.pan) + Math.abs(tilt - from.tilt);
      if (c < cost) { cost = c; best = { pan, tilt }; }
    }
  }
  return best ?? from;
}

/** Where a light with these motor angles lands on the floor. */
export function landsAt(f: Fixture, a: Aim): Point {
  const lean = rad(a.tilt - TILT_RANGE / 2);
  const turn = rad(a.pan - PAN_RANGE / 2);
  const r = Math.tan(lean) * f.y;
  return { x: f.x + Math.sin(turn) * r, z: f.z + Math.cos(turn) * r };
}

/** One walking line to every clear door, from the far end of the group that should use it. Never through smoke. */
export function lightRoutes(smoke: readonly number[], closed: readonly string[] = [], hall: Hall = DEFAULT_HALL): LightRoute[] {
  const smokeSet = new Set(smoke);
  const people: Record<number, number> = {};
  hall.cells.forEach((_, i) => { if (isWalkable(i, hall) && !smokeSet.has(i)) people[i] = 2; });
  // Green light also keeps off the floor in front of the door that leads nowhere.
  const front = hall.cells.findIndex((_, i) => { const p = cellToWorld(i, hall); return isWalkable(i, hall) && Math.hypot(p.x - DEAD_END.x, p.z - DEAD_END.z) < 1; });
  const keepOff = new Set([...smoke, front]);
  const { splits } = assignExits(people, smoke, closed, hall);
  const routes: LightRoute[] = [];
  for (const exit of hall.exits) {
    if (closed.includes(exit.id) || smokeSet.has(exit.cell)) continue;
    const { dist, nextTowardExit } = buildExitField(exit, keepOff, hall);
    let start = -1;
    for (const [cell, parts] of Object.entries(splits)) {
      const c = Number(cell);
      if (parts.some((p) => p.exitId === exit.id) && dist[c] > (start < 0 ? 0 : dist[start])) start = c;
    }
    if (start < 0) continue;
    const points: Point[] = [cellToWorld(start, hall)];
    for (let c = start; c !== exit.cell;) {
      c = nextTowardExit[c];
      points.push(cellToWorld(c, hall));
    }
    points.push(exitDoorPoint(exit, hall));
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    routes.push({ exitId: exit.id, points, length });
  }
  return routes;
}

export function pointAlong(r: LightRoute, metres: number): Point {
  let left = Math.max(0, Math.min(r.length, metres));
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1];
    const b = r.points[i];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= d && d > 0) return { x: a.x + ((b.x - a.x) * left) / d, z: a.z + ((b.z - a.z) * left) / d };
    left -= d;
  }
  return r.points[r.points.length - 1];
}

export interface Pool { fixture: Fixture; exitId: string; at: Point; level: number }

/** Shares the rig between the routes by length, nearest lights first, and says where every pool is at this second. */
export function lightPools(routes: readonly LightRoute[], seconds: number, rig: readonly Fixture[] = RIG): Pool[] {
  if (!routes.length) return [];
  const total = routes.reduce((s, r) => s + r.length, 0);
  const share = routes.map((r) => Math.max(1, Math.floor((r.length / total) * rig.length)));
  while (share.reduce((a, b) => a + b, 0) > rig.length) share[share.indexOf(Math.max(...share))]--;
  for (let i = 0; share.reduce((a, b) => a + b, 0) < rig.length; i++) share[i % share.length]++;
  const free = [...rig];
  const pools: Pool[] = [];
  const order = routes.map((_, i) => i);
  for (let k = 0; k < Math.max(...share); k++) {
    for (const i of order) {
      if (k >= share[i]) continue;
      const mid = pointAlong(routes[i], routes[i].length * 0.55);
      free.sort((a, b) => Math.hypot(a.x - mid.x, a.z - mid.z) - Math.hypot(b.x - mid.x, b.z - mid.z));
      const fixture = free.shift()!;
      const s = (seconds * POOL_SPEED + (k * routes[i].length) / share[i]) % routes[i].length;
      const edge = Math.min(s, routes[i].length - s);
      pools.push({ fixture, exitId: routes[i].exitId, at: pointAlong(routes[i], s), level: Math.min(1, 0.25 + edge) });
    }
  }
  return pools;
}

/** Eight channels a light: pan, pan fine, tilt, tilt fine, dimmer, red, green, blue. */
export const CHANNELS = 8;
export function dmxFrame(aims: ReadonlyMap<number, { aim: Aim; level: number; rgb: [number, number, number] }>): Uint8Array {
  const out = new Uint8Array(512);
  for (const [id, { aim, level, rgb }] of aims) {
    const o = (id - 1) * CHANNELS;
    const pan = Math.round((aim.pan / PAN_RANGE) * 65535);
    const tilt = Math.round((aim.tilt / TILT_RANGE) * 65535);
    out.set([pan >> 8, pan & 255, tilt >> 8, tilt & 255, Math.round(level * 255), ...rgb], o);
  }
  return out;
}

/** Art-Net ArtDmx packet: the network language lighting desks and stage lights already speak. */
export function artDmx(data: Uint8Array, universe = 0, sequence = 1): Uint8Array {
  const p = new Uint8Array(18 + data.length);
  p.set([65, 114, 116, 45, 78, 101, 116, 0, 0x00, 0x50, 0, 14, sequence & 255, 0, universe & 255, (universe >> 8) & 127, data.length >> 8, data.length & 255]);
  p.set(data, 18);
  return p;
}

/** A lamp leaning further than this throws a long weak smear instead of a pool. */
export const MAX_LEAN = 62;

/** Doors that fewer than two lamps can light well. The manager should see this before opening, not in a fire. */
export function weakDoors(rig: readonly Fixture[] = RIG, hall: Hall = DEFAULT_HALL): string[] {
  return hall.exits.filter((e) => {
    const p = exitDoorPoint(e, hall);
    return rig.filter((f) => deg(Math.atan2(Math.hypot(p.x - f.x, p.z - f.z), f.y)) <= MAX_LEAN).length < 2;
  }).map((e) => e.name);
}
