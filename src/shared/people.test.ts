import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, oneEach, SIDE, tilesOf } from './people';

test('tiles cover the whole picture', () => {
  const t = tilesOf(1920, 1080, 3).slice(1);
  assert.ok(Math.abs(Math.max(...t.map((q) => q.x + q.w)) - 1920) < 0.01 && Math.abs(Math.max(...t.map((q) => q.y + q.h)) - 1080) < 0.01);
  assert.equal(tilesOf(640, 480, 1).length, 1);
});
test('one strong cell becomes one person box in picture coordinates', () => {
  const out = new Float32Array(3549 * 85); const k = (52 * 52 + 13 * 26 + 13) * 85; // step 16, middle of the picture
  out.set([0, 0, Math.log(4), Math.log(10), 0.9, 0.9], k);
  const b = decode(out, { x: 0, y: 0, w: 832, h: 832 }, { w: 832, h: 832 });
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].x, b[0].y, b[0].w, b[0].h].map(Math.round), [(208 - 32) * 2, (208 - 80) * 2, 128, 320]);
  assert.equal(SIDE, 416);
});
test('the same person seen by two tiles is counted once, two people side by side are both kept', () => {
  const p = { x: 10, y: 10, w: 40, h: 100, score: 0.9 };
  assert.equal(oneEach([p, { ...p, x: 13, score: 0.6 }]).length, 1);
  assert.equal(oneEach([p, { ...p, x: 55, score: 0.6 }]).length, 2);
});
