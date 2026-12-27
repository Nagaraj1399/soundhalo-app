/**
 * Which way Halo, the running guide, should go on one screen.
 * Pure and tested: a screen knows only the door on its left and the door on its right.
 */
export interface HaloPlan {
  /** 'show' = normal night, 'run' = lead people, 'wait' = no clear door by this screen, 'off' = link lost, trust the exit signs */
  mode: 'show' | 'run' | 'wait' | 'off';
  /** Directions Halo runs in. Two entries mean the crowd is split between both doors. */
  directions: ('left' | 'right')[];
}

/** After this long without news in an alarm, old directions are not safe to show. */
export const HALO_LINK_LOST_MS = 12_000;

export function haloPlan(input: {
  alarm: boolean;
  leftExit: string;
  rightExit: string;
  openExitIds: readonly string[];
  silentMs: number;
}): HaloPlan {
  if (!input.alarm) return { mode: 'show', directions: [] };
  if (input.silentMs >= HALO_LINK_LOST_MS) return { mode: 'off', directions: [] };
  const directions: HaloPlan['directions'] = [];
  if (input.openExitIds.includes(input.leftExit)) directions.push('left');
  if (input.openExitIds.includes(input.rightExit)) directions.push('right');
  return { mode: directions.length ? 'run' : 'wait', directions };
}
