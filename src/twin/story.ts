import {
  DEFAULT_LAYOUT,
  findRoute,
  isRoom,
  spokenRoute,
  type Layout,
  type Route,
  type Zone,
} from '../shared/building';
import { HALF_CORR, columnToX, roomAnchors, zoneToX } from './geometry';
import type { PersonPose } from './person';

export const STORY_DURATION = 34;

export type StoryCameraBeat = 'high' | 'bed' | 'shoulder' | 'window' | 'stairs';

export interface StoryActorState {
  visible: boolean;
  x: number;
  z: number;
  yaw: number;
  pose: PersonPose;
  railSide?: 'left' | 'right';
  walkDistance: number;
}

export interface StorySoundCue {
  id: string;
  at: number;
  kind: 'wake' | 'speak' | 'chime';
  text?: string;
  side?: 'left' | 'right';
}

export interface StoryFrame {
  time: number;
  room: string;
  smoke: Zone[];
  alarm: boolean;
  /** True when the corridor smoke has been cleared for safe escort out. */
  cleared: boolean;
  route: Route | null;
  caption: string;
  title: string | null;
  cameraBeat: StoryCameraBeat;
  phoneLit: boolean;
  doorOpen: number; // 0 closed .. 1 open
  guest: StoryActorState;
  staff: StoryActorState;
  /** World-space origin of the active exit chime wave, if any. */
  soundOrigin: { x: number; z: number } | null;
  /** Green checkmark on stairs B once both reach safety. */
  safeTick: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Shortest signed angle lerp in radians. */
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.max(0, Math.min(1, t));
}

/**
 * Pure 34-second escape story timeline driven by the real route engine.
 * Every movement follows findRoute / spokenRoute for the exact smoke state at that moment;
 * neither the guest nor the staff rescuer ever enters a smoky zone.
 */
export function storyStateAt(rawTime: number, layout: Layout = DEFAULT_LAYOUT): StoryFrame {
  const time = Math.max(0, Math.min(STORY_DURATION, rawTime));
  const room = isRoom('209', layout) ? '209' : (layout.bottom.find(Boolean) ?? layout.top.find(Boolean) ?? '209');
  const anc = roomAnchors(room, layout);
  const cols = Math.max(layout.top.length, layout.bottom.length);

  // Corridor rail lane on the guest's side (south wall for bottom row, north wall for top row)
  const corrZ = anc.sign * 0.42;
  const staffCorrZ = -anc.sign * 0.26;
  const stairsBX = zoneToX('B', layout);
  const c4X = columnToX(Math.min(4, cols), cols);
  // Stop cleanly inside C4 (well west of C5's smoke boundary)
  const stopX = Math.min(c4X + 0.25, stairsBX - 3.0);

  // Exact smoke state per story chapter:
  // 0..4s: quiet night (no smoke)
  // 4..18s: fire at stairs A -> findRoute sends guest east to stairs B
  // 18..26.6s: smoke fills C5 ahead between C4 and stairs B -> findRoute returns 'stay'
  // 26.6..34s: C5 smoke cleared first (stairs A still smoldering far west or cleared at 27s);
  //            clear C5 at 26.5s so corridor C3..C6..B is completely clear before staff walks to room 209!
  const smoke: Zone[] =
    time < 4
      ? []
      : time < 18
        ? ['A']
        : time < 26.5
          ? ['A', 'C5']
          : ['A'];

  const alarm = smoke.length > 0;
  const cleared = time >= 26.5;

  // Real route engine outputs
  const routeToB = findRoute(room, ['A'], layout);
  const routeStay = findRoute(room, ['A', 'C5'], layout);
  const route: Route | null =
    time < 8
      ? null
      : time < 18
        ? routeToB
        : time < 26.5
          ? routeStay
          : routeToB;

  const captionRouteB = spokenRoute(routeToB, false, 'en');
  const captionChanged = spokenRoute(routeStay, true, 'en');

  let caption = '';
  let title: string | null = null;
  let cameraBeat: StoryCameraBeat = 'high';
  let phoneLit = false;
  let doorOpen = 0;
  let soundOrigin: { x: number; z: number } | null = null;
  let safeTick = false;

  // Yaw convention: 0 = +Z (South), +PI/2 = +X (East -> Stairs B), PI = -Z (North), -PI/2 = -X (West -> Stairs A)
  const faceIntoCorridor = anc.sign > 0 ? Math.PI : 0;
  const faceIntoRoom = anc.sign > 0 ? 0 : Math.PI;
  const faceEast = Math.PI / 2;
  const faceWest = -Math.PI / 2;

  // Default guest asleep on bed (head toward outer wall, feet toward corridor)
  const guest: StoryActorState = {
    visible: true,
    x: anc.bedX,
    z: anc.bedZ,
    yaw: faceIntoCorridor,
    pose: 'asleep',
    walkDistance: 0,
  };

  // Staff waits out of sight at stairs B until 27 s (after C5 smoke clears)
  const staff: StoryActorState = {
    visible: false,
    x: stairsBX,
    z: staffCorrZ,
    yaw: faceWest,
    pose: 'standing',
    walkDistance: 0,
  };

  if (time < 4) {
    caption = `Room ${room}. A blind guest is asleep.`;
    cameraBeat = 'high';
  } else if (time < 8) {
    caption = 'Fire at stairs A. The map on the wall cannot help her.';
    cameraBeat = 'bed';
    phoneLit = time >= 7.2;
  } else if (time < 12) {
    caption = captionRouteB;
    cameraBeat = 'bed';
    phoneLit = true;
    soundOrigin = { x: stairsBX, z: 0 };
    guest.pose = 'sitting_up';
    guest.x = anc.sitX;
    guest.z = anc.sitZ;
    guest.yaw = faceEast; // facing bedside table & doorway
  } else if (time < 18) {
    caption = captionRouteB;
    cameraBeat = 'shoulder';
    phoneLit = true;
    soundOrigin = { x: stairsBX, z: 0 };

    if (time < 13.0) {
      // Stands up and steps to room walkway
      const u = smooth((time - 12.0) / 1.0);
      guest.pose = u < 0.35 ? 'standing' : 'walking';
      guest.x = lerp(anc.sitX, anc.standX, u);
      guest.z = lerp(anc.sitZ, anc.standZ, u);
      guest.yaw = lerpAngle(faceEast, faceIntoCorridor, u);
      guest.walkDistance = u * 0.7;
      doorOpen = smooth((time - 12.4) / 0.7);
    } else if (time < 14.8) {
      // Walks through open door into corridor and turns right (east toward stairs B)
      const u = smooth((time - 13.0) / 1.8);
      doorOpen = 1;
      guest.pose = 'walking';
      guest.x = anc.doorX;
      guest.z = lerp(anc.standZ, corrZ, u);
      guest.yaw = u > 0.72 ? lerpAngle(faceIntoCorridor, faceEast, (u - 0.72) / 0.28) : faceIntoCorridor;
      guest.walkDistance = 0.7 + u * Math.abs(anc.standZ - corrZ);
    } else {
      // Walks east along south corridor rail toward stairs B, stopping cleanly inside C4 before C5
      const u = smooth((time - 14.8) / 3.2);
      doorOpen = lerp(1, 0.35, Math.min(1, (time - 15.2) / 1.4));
      guest.pose = 'rail_walk';
      guest.railSide = anc.sign > 0 ? 'right' : 'left';
      guest.x = lerp(anc.doorX, stopX, u);
      guest.z = corrZ;
      guest.yaw = faceEast;
      guest.walkDistance = 2.8 + u * Math.abs(stopX - anc.doorX);
    }
  } else if (time < 23) {
    // 18s: smoke fills C5 ahead! Guest stops, listens (hand to ear), turns back, returns to room 209
    caption = captionChanged;
    cameraBeat = 'shoulder';
    phoneLit = true;
    soundOrigin = null; // Stay inside: no exit chime

    if (time < 19.6) {
      // Stops and raises hand to ear listening to the changed instruction
      guest.pose = 'listening';
      guest.x = stopX;
      guest.z = corrZ;
      guest.yaw = faceEast;
      guest.walkDistance = 2.8 + Math.abs(stopX - anc.doorX);
      doorOpen = 0.55;
    } else if (time < 20.3) {
      // Turns smoothly 180 deg back toward room 209
      const u = smooth((time - 19.6) / 0.7);
      guest.pose = 'standing';
      guest.x = stopX;
      guest.z = corrZ;
      guest.yaw = lerpAngle(faceEast, faceWest, u);
      guest.walkDistance = 2.8 + Math.abs(stopX - anc.doorX);
      doorOpen = lerp(0.55, 1, u);
    } else if (time < 21.8) {
      // Walks west along corridor back to room 209 doorway (never entering C5 or A)
      const u = smooth((time - 20.3) / 1.5);
      guest.pose = 'rail_walk';
      guest.railSide = anc.sign > 0 ? 'left' : 'right';
      guest.x = lerp(stopX, anc.doorX, u);
      guest.z = corrZ;
      guest.yaw = faceWest;
      guest.walkDistance = 5.0 + u * Math.abs(stopX - anc.doorX);
      doorOpen = 1;
    } else {
      // Steps back inside room 209 toward window
      const u = smooth((time - 21.8) / 1.2);
      guest.pose = 'walking';
      guest.x = lerp(anc.doorX, anc.windowX, u);
      guest.z = lerp(corrZ, anc.windowZ, u);
      guest.yaw = lerpAngle(faceWest, faceIntoRoom, Math.min(1, u * 2.2));
      guest.walkDistance = 7.4 + u * Math.abs(anc.windowZ - corrZ);
      doorOpen = lerp(1, 0, smooth((time - 22.3) / 0.7));
    }
  } else if (time < 27) {
    // 23..27s: Back in room 209, door closed, sitting by the moonlight window waiting for staff
    caption = 'The hotel desk knows she is there.';
    cameraBeat = 'window';
    phoneLit = true;
    doorOpen = 0;
    guest.pose = 'window_wait';
    guest.x = anc.windowX;
    guest.z = anc.windowZ;
    guest.yaw = faceIntoCorridor + 0.35;
    guest.walkDistance = 0;

    // Once C5 clears at 26.5s, staff appears at stairs B ready to walk in
    if (time >= 26.5) {
      staff.visible = true;
      staff.x = stairsBX;
      staff.z = staffCorrZ;
      staff.yaw = faceWest;
      staff.pose = 'standing';
    }
  } else if (time < 32) {
    // 27..32s: C5 smoke is cleared; staff with torch & breathing mask walks to room 209 and escorts her to stairs B
    caption = 'Corridor clear to stairs B. Staff guides her to the safe exit.';
    cameraBeat = time < 29.4 ? 'shoulder' : 'stairs';
    soundOrigin = { x: stairsBX, z: 0 };
    staff.visible = true;

    if (time < 29.0) {
      // Staff walks briskly from stairs B to room 209 door (27..29s)
      const u = smooth((time - 27.0) / 2.0);
      staff.pose = 'walking';
      staff.x = lerp(stairsBX, anc.doorX + 0.25, u);
      staff.z = staffCorrZ;
      staff.yaw = faceWest;
      staff.walkDistance = u * Math.abs(stairsBX - anc.doorX);

      // Door opens as staff arrives; guest stands up from window and walks to doorway
      doorOpen = smooth((time - 28.0) / 0.8);
      if (time < 28.0) {
        guest.pose = 'window_wait';
        guest.x = anc.windowX;
        guest.z = anc.windowZ;
        guest.yaw = faceIntoCorridor;
      } else {
        const gu = smooth((time - 28.0) / 1.0);
        guest.pose = 'walking';
        guest.x = lerp(anc.windowX, anc.doorX, gu);
        guest.z = lerp(anc.windowZ, anc.sign * (HALF_CORR + 0.35), gu);
        guest.yaw = faceIntoCorridor;
        guest.walkDistance = gu * 1.4;
      }
    } else if (time < 29.6) {
      // Step into corridor together and turn east toward stairs B
      const u = smooth((time - 29.0) / 0.6);
      doorOpen = 1;
      guest.pose = 'walking';
      guest.x = anc.doorX;
      guest.z = lerp(anc.sign * (HALF_CORR + 0.35), corrZ, u);
      guest.yaw = lerpAngle(faceIntoCorridor, faceEast, u);
      guest.walkDistance = 1.4 + u * 0.9;

      staff.pose = 'walking';
      staff.x = lerp(anc.doorX + 0.25, anc.doorX + 0.72, u);
      staff.z = staffCorrZ;
      staff.yaw = lerpAngle(faceWest, faceEast, u);
      staff.walkDistance = 9.0 + u * 0.5;
    } else {
      // Walk together east along clear corridor C3 -> C4 -> C5 -> C6 -> Stairs B
      const u = smooth((time - 29.6) / 2.4);
      doorOpen = lerp(1, 0.25, Math.min(1, (time - 29.8) / 1.0));
      const walkDist = Math.abs(stairsBX - anc.doorX);

      guest.pose = 'rail_walk';
      guest.railSide = anc.sign > 0 ? 'right' : 'left';
      guest.x = lerp(anc.doorX, stairsBX - 0.35, u);
      guest.z = corrZ;
      guest.yaw = faceEast;
      guest.walkDistance = 2.3 + u * walkDist;

      staff.pose = 'walking';
      staff.x = lerp(anc.doorX + 0.72, stairsBX + 0.22, u);
      staff.z = staffCorrZ;
      staff.yaw = faceEast;
      staff.walkDistance = 9.5 + u * walkDist;
    }
  } else {
    // 32..34s: Both reach stairs B, safe green tick + title
    caption = 'Safe at stairs B.';
    title = 'Hear your way out.';
    cameraBeat = 'stairs';
    safeTick = true;
    soundOrigin = null;
    doorOpen = 0.2;

    guest.pose = 'standing';
    guest.x = stairsBX - 0.32;
    guest.z = corrZ * 0.5;
    guest.yaw = faceEast;

    staff.visible = true;
    staff.pose = 'standing';
    staff.x = stairsBX + 0.25;
    staff.z = staffCorrZ * 0.5;
    staff.yaw = faceWest;
  }

  return {
    time,
    room,
    smoke,
    alarm,
    cleared,
    route,
    caption,
    title,
    cameraBeat,
    phoneLit,
    doorOpen,
    guest,
    staff,
    soundOrigin,
    safeTick,
  };
}

/** Deterministic audio cues triggered during /?story when the user enables sound. */
export function storySoundCues(layout: Layout = DEFAULT_LAYOUT): StorySoundCue[] {
  const room = isRoom('209', layout) ? '209' : (layout.bottom.find(Boolean) ?? layout.top.find(Boolean) ?? '209');
  const routeB = findRoute(room, ['A'], layout);
  const routeStay = findRoute(room, ['A', 'C5'], layout);
  const sideB: 'left' | 'right' = routeB.kind === 'go' ? routeB.side : 'right';

  return [
    { id: 'wake', at: 4.2, kind: 'wake' },
    { id: 'route-b', at: 8.1, kind: 'speak', text: spokenRoute(routeB, false, 'en') },
    { id: 'chime-b-1', at: 12.6, kind: 'chime', side: sideB },
    { id: 'chime-b-2', at: 15.2, kind: 'chime', side: sideB },
    { id: 'route-stay', at: 18.1, kind: 'speak', text: spokenRoute(routeStay, true, 'en') },
    { id: 'desk-knows', at: 23.2, kind: 'speak', text: 'The hotel desk knows she is there.' },
    { id: 'chime-escort', at: 27.6, kind: 'chime', side: sideB },
    { id: 'escort', at: 28.4, kind: 'speak', text: 'Corridor clear to stairs B. Staff guides her out.' },
  ];
}
