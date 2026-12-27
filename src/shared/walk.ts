import { DEFAULT_LAYOUT, layoutColumns, roomPlace, type Lang, type Layout } from './building';

export type Heading = 'N' | 'E' | 'S' | 'W';
export type WalkTarget = 'A' | 'B';

export interface WalkState {
  room: string;
  layout: Layout;
  /** 0 = stairs A, 1..cols = corridor columns, cols + 1 = stairs B. */
  column: number;
  /** True while standing in the doorway of the starting room. */
  atDoor: boolean;
  heading: Heading;
  target: WalkTarget;
  foundA: boolean;
  foundB: boolean;
  steps: number;
}

export interface PassedDoor {
  room: string;
  side: 'left' | 'right';
  relPos: { x: number; z: number };
}

export interface WalkStepResult {
  state: WalkState;
  event: 'step' | 'wall' | 'reached_target' | 'wrong_stairs' | 'completed';
  passedDoor: PassedDoor | null;
  reachedExit: WalkTarget | null;
}

const HEADING_VEC: Record<Heading, { fx: number; fz: number; rx: number; rz: number }> = {
  N: { fx: 0, fz: -1, rx: 1, rz: 0 },
  E: { fx: 1, fz: 0, rx: 0, rz: 1 },
  S: { fx: 0, fz: 1, rx: -1, rz: 0 },
  W: { fx: -1, fz: 0, rx: 0, rz: -1 },
};

const LEFT_MAP: Record<Heading, Heading> = { N: 'W', W: 'S', S: 'E', E: 'N' };
const RIGHT_MAP: Record<Heading, Heading> = { N: 'E', E: 'S', S: 'W', W: 'N' };

export const DOOR_Z_OFFSET = 0.72;

export const headingVector = (h: Heading) => HEADING_VEC[h];

/** Rotation around Y in Three.js for a figure whose forward faces +Z at yaw 0. */
export const headingYaw = (h: Heading): number => {
  const { fx, fz } = HEADING_VEC[h];
  return Math.atan2(fx, fz);
};

export const turnLeftHeading = (h: Heading): Heading => LEFT_MAP[h];
export const turnRightHeading = (h: Heading): Heading => RIGHT_MAP[h];

export function createWalk(room: string, layout: Layout = DEFAULT_LAYOUT, target: WalkTarget = 'A'): WalkState {
  const { column, top } = roomPlace(room, layout);
  return {
    room,
    layout,
    column,
    atDoor: true,
    // Top-row rooms face south (+Z) into the corridor; bottom-row rooms face north (-Z).
    heading: top ? 'S' : 'N',
    target,
    foundA: false,
    foundB: false,
    steps: 0,
  };
}

export function resetForNextExit(state: WalkState): WalkState {
  const next = createWalk(state.room, state.layout, 'B');
  return { ...next, foundA: true, foundB: state.foundB };
}

export function turnLeft(state: WalkState): WalkState {
  return { ...state, heading: LEFT_MAP[state.heading] };
}

export function turnRight(state: WalkState): WalkState {
  return { ...state, heading: RIGHT_MAP[state.heading] };
}

export function walkerCoords(state: WalkState): { x: number; z: number; facing: number } {
  const { top } = roomPlace(state.room, state.layout);
  return {
    x: state.column,
    z: state.atDoor ? (top ? -DOOR_Z_OFFSET : DOOR_Z_OFFSET) : 0,
    facing: headingYaw(state.heading),
  };
}

export function exitCoords(exit: WalkTarget, layout: Layout = DEFAULT_LAYOUT): { x: number; z: number } {
  return { x: exit === 'A' ? 0 : layoutColumns(layout) + 1, z: 0 };
}

/**
 * Converts a world point (x in columns, z across corridor) into Web Audio listener coordinates:
 * -x = left ear, +x = right ear, -z = straight ahead, +z = behind.
 */
export function relativeSoundPos(
  listener: { x: number; z: number; heading: Heading },
  source: { x: number; z: number },
  scale = 1.6,
): { x: number; z: number } {
  const dx = (source.x - listener.x) * scale;
  const dz = (source.z - listener.z) * scale;
  const { fx, fz, rx, rz } = HEADING_VEC[listener.heading];
  const localRight = dx * rx + dz * rz;
  const localForward = dx * fx + dz * fz;
  return {
    x: Math.abs(localRight) < 1e-9 ? 0 : localRight,
    z: Math.abs(localForward) < 1e-9 ? 0 : -localForward,
  };
}

/** Sound position of the exit currently being sought, relative to the guest's ears. */
export function targetChimePos(state: WalkState): { x: number; z: number } {
  const pos = walkerCoords(state);
  return relativeSoundPos({ x: pos.x, z: pos.z, heading: state.heading }, exitCoords(state.target, state.layout));
}

/** Directional fire-exit chime position as if standing at the room door facing the corridor. */
export function fireChimePos(side: 'left' | 'right'): { x: number; z: number } {
  return { x: side === 'left' ? -2.4 : 2.4, z: -0.6 };
}

/** Moves one door along the corridor in the facing direction, or bumps into a wall. */
export function stepForward(state: WalkState): WalkStepResult {
  const cols = layoutColumns(state.layout);
  // Facing north or south across the corridor hits the wall.
  if (state.heading === 'N' || state.heading === 'S') {
    return { state, event: 'wall', passedDoor: null, reachedExit: null };
  }
  const delta = state.heading === 'E' ? 1 : -1;
  const nextCol = state.column + delta;
  if (nextCol < 0 || nextCol > cols + 1) {
    return { state, event: 'wall', passedDoor: null, reachedExit: null };
  }

  const baseNext: WalkState = {
    ...state,
    column: nextCol,
    atDoor: false,
    steps: state.steps + 1,
  };

  if (nextCol === 0 || nextCol === cols + 1) {
    const exit: WalkTarget = nextCol === 0 ? 'A' : 'B';
    if (exit !== state.target) {
      return { state: baseNext, event: 'wrong_stairs', passedDoor: null, reachedExit: exit };
    }
    const foundA = state.foundA || exit === 'A';
    const foundB = state.foundB || exit === 'B';
    const doneState: WalkState = { ...baseNext, foundA, foundB };
    return {
      state: doneState,
      event: foundA && foundB ? 'completed' : 'reached_target',
      passedDoor: null,
      reachedExit: exit,
    };
  }

  // Passed a corridor column: detect door on guest's own wall first, or opposite wall if own slot is empty.
  const { top } = roomPlace(state.room, state.layout);
  const ownRoom = (top ? state.layout.top : state.layout.bottom)[nextCol - 1] ?? '';
  const oppRoom = (top ? state.layout.bottom : state.layout.top)[nextCol - 1] ?? '';

  let passedDoor: PassedDoor | null = null;
  const chosenRoom = ownRoom || oppRoom;
  if (chosenRoom) {
    const doorTop = Boolean(ownRoom ? top : !top);
    const doorZ = doorTop ? -DOOR_Z_OFFSET : DOOR_Z_OFFSET;
    const relPos = relativeSoundPos({ x: nextCol, z: 0, heading: state.heading }, { x: nextCol, z: doorZ });
    const side: 'left' | 'right' = relPos.x < 0 ? 'left' : 'right';
    passedDoor = { room: chosenRoom, side, relPos };
  }

  return { state: baseNext, event: 'step', passedDoor, reachedExit: null };
}

/** Short spoken fact for each walk action, in English or Hindi. */
export function walkCueText(result: WalkStepResult, lang: Lang = 'en'): string {
  const hi = lang === 'hi';
  if (result.event === 'wall') {
    return hi ? 'सामने दीवार है। बाएँ या दाएँ मुड़ें।' : 'Wall ahead. Turn left or right.';
  }
  if (result.event === 'completed') {
    return hi
      ? `आप सीढ़ी ${result.reachedExit} पर पहुँच गए। आपने दोनों रास्ते चलकर सीख लिए हैं।`
      : `You reached stairs ${result.reachedExit}. You walked both exits.`;
  }
  if (result.event === 'reached_target') {
    return hi
      ? `आप सीढ़ी ${result.reachedExit} पर पहुँच गए।`
      : `You reached stairs ${result.reachedExit}.`;
  }
  if (result.event === 'wrong_stairs') {
    const want = result.state.target;
    return hi
      ? `यह सीढ़ी ${result.reachedExit} है। सीढ़ी ${want} के लिए मुड़कर वापस जाएँ।`
      : `That is stairs ${result.reachedExit}. Turn around to find stairs ${want}.`;
  }
  if (result.passedDoor) {
    const { room, side } = result.passedDoor;
    return hi
      ? `कमरा ${room} का दरवाज़ा आपके ${side === 'left' ? 'बाएँ' : 'दाएँ'} है।`
      : `Door ${room} on your ${side}.`;
  }
  return hi ? 'गलियारे में एक कदम आगे।' : 'Clear wall.';
}
