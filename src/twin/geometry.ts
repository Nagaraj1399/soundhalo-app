import { layoutColumns, roomPlace, type Layout, type Zone } from '../shared/building';

/** Shared architectural dimensions (1 unit = 1 meter, Y = 0 is floor surface). */
export const CELL_W = 2.4;
export const STAIR_W = 2.4;
export const CORR_D = 1.9;
export const HALF_CORR = CORR_D / 2; // 0.95
export const ROOM_D = 2.9;
export const WALL_H = 1.52;
export const WALL_T = 0.12;
export const DOOR_W = 0.84;
export const DOOR_H = 1.42;
export const DOOR_OFFSET_X = 0.46; // centered on clear walkway side of each 2.4 m room
export const RAIL_Y = 0.86;
export const BED_TOP_Y = 0.44;
export const PLINTH_H = 0.26;
export const TABLE_COLOR = 0x0d1210;

/** Converts column index (0 = stairs A, 1..cols = corridor, cols+1 = stairs B) to centered world X. */
export function columnToX(col: number, cols: number): number {
  const center = (cols + 1) / 2;
  if (col <= 0) return -((cols * CELL_W) / 2 + STAIR_W / 2);
  if (col >= cols + 1) return (cols * CELL_W) / 2 + STAIR_W / 2;
  return (col - center) * CELL_W;
}

/** Converts a Zone ID ('A', 'C1'..'C10', 'B') into world X. */
export function zoneToX(zone: Zone, layout: Layout): number {
  const cols = layoutColumns(layout);
  if (zone === 'A') return columnToX(0, cols);
  if (zone === 'B') return columnToX(cols + 1, cols);
  const idx = Number(zone.slice(1));
  return columnToX(idx, cols);
}

/** Converts world X back to the Zone it occupies. */
export function xToZone(x: number, layout: Layout): Zone {
  const cols = layoutColumns(layout);
  const halfCorrW = (cols * CELL_W) / 2;
  if (x <= -halfCorrW) return 'A';
  if (x >= halfCorrW) return 'B';
  const raw = Math.floor((x + halfCorrW) / CELL_W) + 1;
  const clamped = Math.max(1, Math.min(cols, raw));
  return `C${clamped}` as Zone;
}

export interface RoomAnchors {
  cx: number;
  sign: -1 | 1; // -1 for top row (north), +1 for bottom row (south)
  doorX: number;
  doorZ: number;
  hingeX: number;
  /** Mattress center for lying asleep (head near outer wall, feet toward corridor). */
  bedX: number;
  bedZ: number;
  /** Hips spot when sitting up on edge of bed facing the room walkway. */
  sitX: number;
  sitZ: number;
  /** Standing spot in the clear room walkway aligned with the door. */
  standX: number;
  standZ: number;
  /** Spot beside the moonlight window on the outer wall. */
  windowX: number;
  windowZ: number;
  /** Bedside table surface center for lamp & glowing phone. */
  tableX: number;
  tableZ: number;
}

/** Millimeter-accurate interior anchors for any room in any layout. */
export function roomAnchors(room: string, layout: Layout): RoomAnchors {
  const cols = layoutColumns(layout);
  const { column, top } = roomPlace(room, layout);
  const cx = columnToX(column, cols);
  const sign: -1 | 1 = top ? -1 : 1;
  const toZ = (lz: number) => sign * (HALF_CORR + lz);

  return {
    cx,
    sign,
    doorX: cx + DOOR_OFFSET_X,
    doorZ: sign * HALF_CORR,
    hingeX: cx + DOOR_OFFSET_X + DOOR_W / 2,
    bedX: cx - 0.62,
    bedZ: toZ(1.81),
    sitX: cx - 0.14,
    sitZ: toZ(1.78),
    standX: cx + DOOR_OFFSET_X,
    standZ: toZ(1.52),
    windowX: cx + 0.66,
    windowZ: toZ(2.42),
    tableX: cx + 0.12,
    tableZ: toZ(2.48),
  };
}
