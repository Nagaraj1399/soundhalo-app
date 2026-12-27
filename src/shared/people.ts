/**
 * Finding people in a camera picture with YOLOX-Nano (Megvii, Apache 2.0).
 * Pure code: turns the raw numbers of the network into boxes. It finds bodies, it never looks at who somebody is.
 */
export const SIDE = 416;
export interface Box { x: number; y: number; w: number; h: number; score: number }
export interface Tile { x: number; y: number; w: number; h: number }

/** The whole picture, and for crowds also overlapping parts of it, so that small people far away get enough pixels. */
export function tilesOf(w: number, h: number, across: number): Tile[] {
  const all: Tile[] = [{ x: 0, y: 0, w, h }];
  if (across < 2) return all;
  const down = Math.max(1, Math.round((across * h) / w));
  const over = 0.25;
  const tw = w / (across - (across - 1) * over); const th = h / (down - (down - 1) * over);
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) all.push({ x: i * tw * (1 - over), y: j * th * (1 - over), w: tw, h: th });
  return all;
}

/** Raw output of one tile (rows of 85 numbers) to person boxes in picture coordinates. */
export function decode(out: Float32Array, tile: Tile, whole: { w: number; h: number }, min = 0.35): Box[] {
  const r = Math.min(SIDE / tile.w, SIDE / tile.h);
  const boxes: Box[] = [];
  let row = 0;
  for (const step of [8, 16, 32]) {
    const n = SIDE / step;
    for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++, row++) {
      const k = row * 85;
      const score = out[k + 4] * out[k + 5]; // is something there, and is it a person
      if (score < min) continue;
      const cx = (out[k] + gx) * step; const cy = (out[k + 1] + gy) * step;
      const w = Math.exp(out[k + 2]) * step; const h = Math.exp(out[k + 3]) * step;
      const b = { x: (cx - w / 2) / r + tile.x, y: (cy - h / 2) / r + tile.y, w: w / r, h: h / r, score };
      // A person cut in half by an inner edge of a tile is seen whole by the next tile
      const e = 4 / r;
      if ((tile.x > 1 && b.x < tile.x + e) || (tile.y > 1 && b.y < tile.y + e)) continue;
      if ((tile.x + tile.w < whole.w - 1 && b.x + b.w > tile.x + tile.w - e) || (tile.y + tile.h < whole.h - 1 && b.y + b.h > tile.y + tile.h - e)) continue;
      boxes.push(b);
    }
  }
  return boxes;
}

/** Keeps one box for each person when several tiles saw the same one. */
export function oneEach(boxes: readonly Box[], overlap = 0.45): Box[] {
  const keep: Box[] = [];
  for (const b of [...boxes].sort((a, c) => c.score - a.score)) {
    const same = keep.some((k) => {
      const w = Math.min(b.x + b.w, k.x + k.w) - Math.max(b.x, k.x); const h = Math.min(b.y + b.h, k.y + k.h) - Math.max(b.y, k.y);
      if (w <= 0 || h <= 0) return false;
      const cut = w * h; const a = b.w * b.h; const c = k.w * k.h;
      return cut / (a + c - cut) > overlap || cut / Math.min(a, c) > 0.8;
    });
    if (!same) keep.push(b);
  }
  return keep;
}
