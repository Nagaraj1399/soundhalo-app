import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_HALL } from './hall';
import { HALO_LINK_LOST_MS, haloPlan } from './halo';

const base = { alarm: true, leftExit: 'garden', rightExit: 'main', silentMs: 0 };

test('Halo plays the show when there is no alarm', () => {
  assert.equal(haloPlan({ ...base, alarm: false, openExitIds: ['garden'] }).mode, 'show');
});

test('Halo never runs towards a door that is not open, for every mix of open doors and every screen', () => {
  const ids = DEFAULT_HALL.exits.map((e) => e.id);
  for (let mask = 0; mask < 1 << ids.length; mask++) {
    const openExitIds = ids.filter((_, i) => mask & (1 << i));
    for (const leftExit of ids) {
      for (const rightExit of ids) {
        const p = haloPlan({ ...base, leftExit, rightExit, openExitIds });
        for (const d of p.directions) assert.ok(openExitIds.includes(d === 'left' ? leftExit : rightExit));
        const any = openExitIds.includes(leftExit) || openExitIds.includes(rightExit);
        assert.equal(p.mode, any ? 'run' : 'wait');
      }
    }
  }
});

test('Halo turns round when smoke takes one door, and splits the crowd when both are clear', () => {
  assert.deepEqual(haloPlan({ ...base, openExitIds: ['garden', 'main'] }).directions, ['left', 'right']);
  assert.deepEqual(haloPlan({ ...base, openExitIds: ['garden'] }).directions, ['left']);
});

test('Halo withdraws instead of showing old directions when the link is lost in an alarm', () => {
  const p = haloPlan({ ...base, openExitIds: ['garden'], silentMs: HALO_LINK_LOST_MS });
  assert.deepEqual(p, { mode: 'off', directions: [] });
});
