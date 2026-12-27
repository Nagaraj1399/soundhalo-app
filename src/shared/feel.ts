import type { Route } from './building';
import type { Hazard, TsunamiPlan } from './hazard';

export const VERY_LONG_MS = 1100;
export const LONG_MS = 600;
export const SHORT_MS = 140;
export const INTRA_GAP_MS = 180;
export const GROUP_GAP_MS = 420;
export const REPEAT_GAP_MS = 1600;

export interface FeelSegment {
  kind: 'very_long' | 'long' | 'short' | 'gap';
  ms: number;
  label?: string;
}

export interface FeelOptions {
  hazard?: Hazard;
  quakeHold?: boolean;
  tsunamiPlan?: TsunamiPlan | null;
}

export interface FeelLesson {
  id: 'left' | 'right' | 'doors' | 'stay' | 'changed';
  title: string;
  buzzWords: string;
  meaning: string;
  pattern: number[];
  segments: FeelSegment[];
}

function pushPulses(
  out: FeelSegment[],
  count: number,
  kind: 'very_long' | 'long' | 'short',
  ms: number,
  label: string,
): void {
  for (let i = 0; i < count; i++) {
    if (i > 0) out.push({ kind: 'gap', ms: INTRA_GAP_MS });
    out.push({ kind, ms, label });
  }
}

/**
 * Builds structured vibration segments for a route:
 * - Way changed: 1 very long buzz first
 * - Turn left: 1 long buzz
 * - Turn right: 2 long buzzes
 * - Doors to pass: 1 short tap per door
 * - Stay inside: 5 short taps
 * Ends with a clear pause before repeating.
 */
export function feelSegments(route: Route, changed = false, opts?: FeelOptions): FeelSegment[] {
  const out: FeelSegment[] = [];

  if (opts?.quakeHold) {
    pushPulses(out, 3, 'long', LONG_MS, 'Drop, cover, hold on');
    out.push({ kind: 'gap', ms: REPEAT_GAP_MS });
    return out;
  }

  if (changed) {
    pushPulses(out, 1, 'very_long', VERY_LONG_MS, 'Way changed');
    out.push({ kind: 'gap', ms: GROUP_GAP_MS });
  }

  if (route.kind === 'stay') {
    pushPulses(out, 5, 'short', SHORT_MS, opts?.hazard === 'tsunami' ? 'Stay at your door' : 'Stay inside');
  } else {
    if (route.side === 'left') {
      pushPulses(out, 1, 'long', LONG_MS, 'Turn left');
    } else {
      pushPulses(out, 2, 'long', LONG_MS, 'Turn right');
    }
    if (route.doors > 0) {
      out.push({ kind: 'gap', ms: GROUP_GAP_MS });
      pushPulses(out, route.doors, 'short', SHORT_MS, `Pass ${route.doors} ${route.doors === 1 ? 'door' : 'doors'}`);
    }
  }

  out.push({ kind: 'gap', ms: REPEAT_GAP_MS });
  return out;
}

/** Converts FeelSegment list into a navigator.vibrate() pattern [on, off, on, ...]. */
export function segmentsToPattern(segments: FeelSegment[]): number[] {
  const pattern: number[] = [];
  for (const seg of segments) {
    if (seg.kind === 'gap') {
      if (pattern.length % 2 === 1) {
        pattern.push(seg.ms);
      } else if (pattern.length > 0) {
        pattern[pattern.length - 1] += seg.ms;
      }
    } else {
      pattern.push(seg.ms);
    }
  }
  // navigator.vibrate expects alternating [buzz, pause, buzz, ...]; trailing pause is handled by cycle timer
  if (pattern.length > 1 && pattern.length % 2 === 0) {
    pattern.pop();
  }
  return pattern;
}

/** Vibration array for navigator.vibrate(pattern). */
export function feelPattern(route: Route, changed = false, opts?: FeelOptions): number[] {
  return segmentsToPattern(feelSegments(route, changed, opts));
}

/** Total duration of one full pattern cycle including the repeat pause. */
export function feelCycleMs(route: Route, changed = false, opts?: FeelOptions): number {
  return feelSegments(route, changed, opts).reduce((sum, seg) => sum + seg.ms, 0);
}

/** Clear plain-text description suitable for large print and refreshable braille displays. */
export function feelSummary(route: Route, changed = false, opts?: FeelOptions): string {
  if (opts?.quakeHold) {
    return 'Earthquake: 3 long buzzes. Drop. Cover your head. Hold on until the shaking stops.';
  }
  const parts: string[] = [];
  if (opts?.hazard === 'tsunami') {
    parts.push(
      opts.tsunamiPlan?.kind === 'upper_floor'
        ? 'Tsunami warning. Go up, not down.'
        : 'Tsunami warning.',
    );
  }
  if (changed) parts.push('Way changed: 1 very long buzz.');
  if (route.kind === 'stay') {
    parts.push(
      opts?.hazard === 'tsunami'
        ? 'Stay at your door: 5 short taps. Staff are coming.'
        : 'Stay inside: 5 short taps.',
    );
  } else {
    parts.push(route.side === 'left' ? 'Turn left: 1 long buzz.' : 'Turn right: 2 long buzzes.');
    if (route.doors > 0) {
      parts.push(`Pass ${route.doors} ${route.doors === 1 ? 'door' : 'doors'}: ${route.doors} short ${route.doors === 1 ? 'tap' : 'taps'}.`);
    }
    if (opts?.hazard === 'tsunami' && opts.tsunamiPlan?.kind === 'upper_floor') {
      parts.push(`Stairs ${route.exit}. Go up to floor ${opts.tsunamiPlan.floor}.`);
    } else if (opts?.hazard === 'tsunami' && opts.tsunamiPlan?.kind === 'high_ground') {
      parts.push(`Stairs ${route.exit}. Staff will lead you to ${opts.tsunamiPlan.place}.`);
    } else if (route.waitAtRefuge) {
      parts.push(`Wait at the safe place by stairs ${route.exit}. Staff are coming.`);
    } else {
      parts.push(`Stairs ${route.exit} straight ahead.`);
    }
  }
  return parts.join(' ');
}

function makeLesson(
  id: FeelLesson['id'],
  title: string,
  buzzWords: string,
  meaning: string,
  segments: FeelSegment[],
): FeelLesson {
  return { id, title, buzzWords, meaning, pattern: segmentsToPattern(segments), segments };
}

export const FEEL_LESSONS: FeelLesson[] = [
  makeLesson('left', 'Turn left', '1 long buzz', 'Turn left from your room door.', [
    { kind: 'long', ms: LONG_MS, label: 'Turn left' },
    { kind: 'gap', ms: REPEAT_GAP_MS },
  ]),
  makeLesson('right', 'Turn right', '2 long buzzes', 'Turn right from your room door.', [
    { kind: 'long', ms: LONG_MS, label: 'Turn right' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'long', ms: LONG_MS, label: 'Turn right' },
    { kind: 'gap', ms: REPEAT_GAP_MS },
  ]),
  makeLesson('doors', 'Pass 2 doors', '2 short taps', 'Count 1 short tap for each room door to pass.', [
    { kind: 'short', ms: SHORT_MS, label: 'Door 1' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'short', ms: SHORT_MS, label: 'Door 2' },
    { kind: 'gap', ms: REPEAT_GAP_MS },
  ]),
  makeLesson('stay', 'Stay inside', '5 short taps', 'Do not leave your room. Close the door and wait by the window.', [
    { kind: 'short', ms: SHORT_MS, label: 'Stay' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'short', ms: SHORT_MS, label: 'Stay' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'short', ms: SHORT_MS, label: 'Stay' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'short', ms: SHORT_MS, label: 'Stay' },
    { kind: 'gap', ms: INTRA_GAP_MS },
    { kind: 'short', ms: SHORT_MS, label: 'Stay' },
    { kind: 'gap', ms: REPEAT_GAP_MS },
  ]),
  makeLesson('changed', 'Way changed', '1 very long buzz first', 'Stop and feel the new direction that follows.', [
    { kind: 'very_long', ms: VERY_LONG_MS, label: 'Way changed' },
    { kind: 'gap', ms: REPEAT_GAP_MS },
  ]),
];

export function supportsVibration(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}
