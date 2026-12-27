import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LAYOUT,
  ROOMS,
  ZONES,
  exitsFor,
  findRoute,
  isRoom,
  isZone,
  layoutRooms,
  parseDutyNames,
  roomPlace,
  routeSteps,
  spokenRoute,
  validateLayout,
  zoneName,
  zones,
  type Layout,
  type Zone,
} from './building';

test('the nearest clear stairs are chosen', () => {
  const r = findRoute('201', ['C5']);
  assert.ok(r.kind === 'go' && r.exit === 'A');
});
test('smoke at the near stairs sends the guest the other way, with their own left and right', () => {
  assert.deepEqual(findRoute('203', ['A']).steps, ['Turn left from your door', 'Pass 3 doors', 'Stairs B straight ahead']);
  assert.deepEqual(findRoute('209', ['A']).steps, ['Turn right from your door', 'Pass 3 doors', 'Stairs B straight ahead']);
  assert.deepEqual(findRoute('206', ['A']).steps, ['Turn left from your door', 'Stairs B straight ahead']);
});
test('with no way through the guest is told to stay', () => {
  assert.equal(findRoute('203', ['A', 'C5']).kind, 'stay');
  assert.equal(findRoute('203', ['C3']).kind, 'stay');
});
test('for every room and every mix of smoke, a route never crosses smoke', () => {
  for (let m = 0; m < 1 << ZONES.length; m++) {
    const smoke = ZONES.filter((_, i) => m & (1 << i)) as Zone[];
    for (const room of ROOMS) {
      const r = findRoute(room, smoke);
      if (r.kind === 'go') assert.ok(!r.path.some((z) => smoke.includes(z)), `${room} ${smoke}`);
    }
  }
});
test('a changed route says so first', () => assert.match(spokenRoute(findRoute('203', ['A']), true), /^Stop\. The way has changed\./));
test('Hindi steps carry the same side, doors and stairs', () => {
  assert.deepEqual(routeSteps(findRoute('203', ['A']), 'hi'), ['दरवाज़े से निकलकर बाएँ मुड़ें', '3 दरवाज़े पार करें', 'सामने सीढ़ी B है']);
  assert.match(spokenRoute(findRoute('209', ['A']), true, 'hi'), /^रुकिए।.*दाएँ/);
  assert.doesNotMatch(spokenRoute(findRoute('203', ['C3']), false), /Leave now/);
});
test('exitsFor returns stairs A then stairs B for a top-row room', () => {
  const [toA, toB] = exitsFor('203');
  assert.ok(toA.kind === 'go' && toA.exit === 'A');
  assert.deepEqual(toA.steps, ['Turn right from your door', 'Pass 2 doors', 'Stairs A straight ahead']);
  assert.ok(toB.kind === 'go' && toB.exit === 'B');
  assert.deepEqual(toB.steps, ['Turn left from your door', 'Pass 3 doors', 'Stairs B straight ahead']);
});
test('exitsFor returns stairs A then stairs B for a bottom-row room', () => {
  const [toA, toB] = exitsFor('209');
  assert.ok(toA.kind === 'go' && toA.exit === 'A');
  assert.deepEqual(toA.steps, ['Turn left from your door', 'Pass 2 doors', 'Stairs A straight ahead']);
  assert.ok(toB.kind === 'go' && toB.exit === 'B');
  assert.deepEqual(toB.steps, ['Turn right from your door', 'Pass 3 doors', 'Stairs B straight ahead']);
  assert.deepEqual(routeSteps(toA, 'hi'), ['दरवाज़े से निकलकर बाएँ मुड़ें', '2 दरवाज़े पार करें', 'सामने सीढ़ी A है']);
  assert.deepEqual(routeSteps(toB, 'hi'), ['दरवाज़े से निकलकर दाएँ मुड़ें', '3 दरवाज़े पार करें', 'सामने सीढ़ी B है']);
});
test('parseDutyNames trims, drops blanks, and caps count and length', () => {
  assert.deepEqual(parseDutyNames(' Ravi ,  , Meera  Das '), ['Ravi', 'Meera Das']);
  const many = Array.from({ length: 15 }, (_, i) => `Helper ${i + 1} with a very long name`).join(',');
  const parsed = parseDutyNames(many);
  assert.equal(parsed.length, 12);
  assert.ok(parsed.every((n) => n.length <= 24));
});

test('validateLayout checks columns, uniqueness, room length, at least one room, and pads shorter row', () => {
  const ok = validateLayout({ floor: ' 3 ', top: ['301', '302', '', '304', '305'], bottom: ['306', '307', '308'] });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.layout, {
      floor: '3',
      top: ['301', '302', '', '304', '305'],
      bottom: ['306', '307', '308', '', ''],
    });
  }

  assert.equal(validateLayout(null).ok, false);
  assert.equal(validateLayout({ floor: '1', top: [], bottom: [] }).ok, false);
  assert.equal(validateLayout({ floor: '1', top: ['', ''], bottom: ['', ''] }).ok, false);
  assert.equal(validateLayout({ floor: '1', top: ['101', '101'], bottom: [] }).ok, false);
  assert.equal(validateLayout({ floor: '1', top: ['101'], bottom: ['101'] }).ok, false);
  assert.equal(validateLayout({ floor: '1', top: ['1A'], bottom: ['1a'] }).ok, false);
  assert.equal(validateLayout({ floor: '1', top: ['12345678901'], bottom: [] }).ok, false);
  assert.equal(
    validateLayout({ floor: '1', top: Array.from({ length: 11 }, (_, i) => String(i + 1)), bottom: [] }).ok,
    false,
  );
  assert.equal(validateLayout({ floor: '1', top: [101], bottom: [] }).ok, false);
  assert.equal(validateLayout(DEFAULT_LAYOUT).ok, true);
});

test('zoneName handles corridor 10 and isZone/isRoom respect custom layouts', () => {
  const tenCol: Layout = {
    floor: '10',
    top: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
    bottom: ['', '', '', '', '', '', '', '', '', ''],
  };
  assert.equal(zoneName('C10'), 'corridor 10');
  assert.equal(isZone('C10', tenCol), true);
  assert.equal(isZone('C10', DEFAULT_LAYOUT), false);
  assert.equal(isRoom('10', tenCol), true);
  assert.equal(isRoom('', tenCol), false);
});

test('for a 5-column layout with one empty cell, every room and every mix of smoke avoids smoke and counts doors accurately', () => {
  const layout: Layout = {
    floor: '3',
    top: ['301', '302', '', '304', '305'],
    bottom: ['306', '307', '308', '309', '310'],
  };
  const floorZones = zones(layout);
  assert.deepEqual(floorZones, ['A', 'C1', 'C2', 'C3', 'C4', 'C5', 'B']);
  const rooms = layoutRooms(layout);
  assert.equal(rooms.length, 9);

  // Spot-check door counts across the empty cell at top[2]
  const [r302A, r302B] = exitsFor('302', layout);
  assert.ok(r302A.kind === 'go' && r302A.doors === 1); // passes 301
  assert.ok(r302B.kind === 'go' && r302B.doors === 2); // skips empty slot, passes 304 and 305
  assert.deepEqual(r302B.steps, ['Turn left from your door', 'Pass 2 doors', 'Stairs B straight ahead']);

  const [r307A, r307B] = exitsFor('307', layout);
  assert.ok(r307A.kind === 'go' && r307A.doors === 1); // passes 306
  assert.ok(r307B.kind === 'go' && r307B.doors === 3); // passes 308, 309, 310 (no empty cell on bottom row)

  const [r304A, r304B] = exitsFor('304', layout);
  assert.ok(r304A.kind === 'go' && r304A.doors === 2); // skips empty slot, passes 302 and 301
  assert.ok(r304B.kind === 'go' && r304B.doors === 1); // passes 305

  // Exhaustive check over all 2^7 = 128 smoke states and all 9 rooms
  for (let m = 0; m < 1 << floorZones.length; m++) {
    const smoke = floorZones.filter((_, i) => m & (1 << i));
    for (const room of rooms) {
      const r = findRoute(room, smoke, layout);
      if (r.kind === 'go') {
        assert.ok(!r.path.some((z) => smoke.includes(z)), `${room} crossed smoke ${smoke}`);
        const { column, top } = roomPlace(room, layout);
        const row = top ? layout.top : layout.bottom;
        const stepDir = r.exit === 'B' ? 1 : -1;
        let expectedDoors = 0;
        for (let col = column + stepDir; col >= 1 && col <= 5; col += stepDir) {
          if (row[col - 1]) expectedDoors += 1;
        }
        assert.equal(r.doors, expectedDoors, `${room} to ${r.exit} with smoke ${smoke}`);
        if (expectedDoors === 0) {
          assert.equal(r.steps.length, 2);
        } else {
          assert.equal(r.steps[1], `Pass ${expectedDoors} ${expectedDoors === 1 ? 'door' : 'doors'}`);
        }
      }
    }
  }
});

test('cannot use stairs: for every room, every mix of smoke, and every safe waiting place combo, never crosses smoke and never sends down stairs', () => {
  const refugeConfigs: ('A' | 'B')[][] = [[], ['A'], ['B'], ['A', 'B']];
  for (const refuges of refugeConfigs) {
    for (let m = 0; m < 1 << ZONES.length; m++) {
      const smoke = ZONES.filter((_, i) => m & (1 << i)) as Zone[];
      for (const room of ROOMS) {
        const r = findRoute(room, smoke, DEFAULT_LAYOUT, { noStairs: true, refuges });
        if (refuges.length === 0) {
          assert.equal(r.kind, 'stay', `${room} with no refuges must stay`);
          continue;
        }
        if (r.kind === 'go') {
          assert.ok(refuges.includes(r.exit), `${room} routed to unmarked refuge ${r.exit}`);
          assert.equal(r.waitAtRefuge, true);
          assert.ok(!r.path.some((z) => smoke.includes(z)), `${room} crossed smoke ${smoke}`);
          const lastStep = r.steps[r.steps.length - 1];
          assert.match(lastStep, new RegExp(`Wait at the safe place by stairs ${r.exit}\\. Staff are coming\\.`));
          assert.doesNotMatch(lastStep, /straight ahead/i);
        }
      }
    }
  }
});

