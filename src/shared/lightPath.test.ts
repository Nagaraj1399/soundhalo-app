import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_HALL } from './hall';
import { worldToCell } from './crowd';
import { DEAD_END, GUARD, GUIDES, PAN_RANGE, RIG, TILT_RANGE, aimAt, artDmx, dmxFrame, landsAt, lightPools, lightRoutes, pointAlong, weakDoors } from './lightPath';

const floor = DEFAULT_HALL.cells.map((c, i) => (c === 'floor' ? i : -1)).filter((i) => i >= 0);

test('motor angles put the light on the asked spot, for every light and floor point', () => {
  for (const f of RIG) for (let x = -9.5; x <= 9.5; x += 1.9) for (let z = -6.5; z <= 6.5; z += 1.3) {
    const a = aimAt(f, { x, z });
    assert.ok(a.pan >= 0 && a.pan <= PAN_RANGE && a.tilt >= 0 && a.tilt <= TILT_RANGE);
    const p = landsAt(f, a);
    assert.ok(Math.hypot(p.x - x, p.z - z) < 1e-6);
  }
});

test('a light following a route turns smoothly, without a half-turn jump', () => {
  for (const r of lightRoutes([])) for (const f of RIG) {
    let a = aimAt(f, pointAlong(r, 0));
    let last = landsAt(f, a);
    for (let s = 0.1; s < r.length; s += 0.1) {
      const p = pointAlong(r, s);
      const n = aimAt(f, p, a);
      // directly under the light a fast turn is unavoidable, so only check away from it
      if (Math.hypot(p.x - f.x, p.z - f.z) > 1) assert.ok(Math.abs(n.pan - a.pan) < 25, `light ${f.id}`);
      a = n;
      last = landsAt(f, a);
    }
    assert.ok(last);
  }
});

test('no light route crosses smoke or ends at a lost door, for every pair of smoke spots', () => {
  let checked = 0;
  for (const a of floor) for (const b of floor) {
    if (b < a) continue;
    const smoke = [a, b];
    for (const r of lightRoutes(smoke)) {
      const exit = DEFAULT_HALL.exits.find((e) => e.id === r.exitId)!;
      assert.ok(!smoke.includes(exit.cell));
      for (let s = 0; s <= r.length; s += 0.25) {
        const p = pointAlong(r, s);
        assert.ok(!smoke.includes(worldToCell(p.x, p.z)));
      }
      checked++;
    }
  }
  assert.ok(checked > 1000);
});

test('every clear door keeps a light path, and every light has one job', () => {
  const exits = DEFAULT_HALL.exits;
  for (let mask = 0; mask < 16; mask++) {
    const smoke = exits.filter((_, i) => mask & (1 << i)).map((e) => e.cell);
    const routes = lightRoutes(smoke);
    assert.equal(routes.length, exits.length - smoke.length);
    const pools = lightPools(routes, 3.3);
    assert.equal(pools.length, routes.length ? RIG.length : 0);
    assert.equal(new Set(pools.map((p) => p.fixture.id)).size, pools.length);
    for (const r of routes) assert.ok(pools.some((p) => p.exitId === r.exitId));
  }
});

test('Art-Net packet follows the published layout', () => {
  const data = dmxFrame(new Map([[2, { aim: { pan: PAN_RANGE / 2, tilt: TILT_RANGE }, level: 1, rgb: [0, 255, 60] as [number, number, number] }]]));
  assert.deepEqual([...data.slice(8, 16)], [128, 0, 255, 255, 255, 0, 255, 60]);
  const p = artDmx(data, 3, 7);
  assert.equal(String.fromCharCode(...p.slice(0, 7)), 'Art-Net');
  assert.deepEqual([...p.slice(7, 18)], [0, 0x00, 0x50, 0, 14, 7, 0, 3, 0, 2, 0]);
  assert.equal(p.length, 530);
});

test('one lamp always closes the door that leads nowhere, and never leads to it', () => {
  assert.ok(!GUIDES.some((f) => f.id === GUARD.id));
  for (const smoke of [[], [16, 17], [16, 17, 39, 29]]) for (const r of lightRoutes(smoke)) for (let s = 0; s <= r.length; s += 0.25) {
    const p = pointAlong(r, s);
    assert.ok(Math.hypot(p.x - DEAD_END.x, p.z - DEAD_END.z) > 1);
  }
});

test('the check before opening names a door the lamps cannot reach', () => {
  assert.deepEqual(weakDoors(), []);
  assert.deepEqual(weakDoors(RIG.filter((f) => f.x < 0)), ['Main door', 'Terrace door']);
});
