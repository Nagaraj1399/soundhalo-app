import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_HALL,
  assignExits,
  describeClubRoute,
  hallRoute,
  isWalkable,
} from './hall';

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('DEFAULT_HALL has 10x7 grid, 4 named exits with expected widths, and a store room wall', () => {
  assert.equal(DEFAULT_HALL.name, 'Demo club');
  assert.equal(DEFAULT_HALL.cols, 10);
  assert.equal(DEFAULT_HALL.rows, 7);
  assert.equal(DEFAULT_HALL.cells.length, 70);
  assert.equal(DEFAULT_HALL.exits.length, 4);

  const byId = new Map(DEFAULT_HALL.exits.map((e) => [e.id, e]));
  assert.equal(byId.get('main')?.width, 1.6);
  assert.equal(byId.get('kitchen')?.width, 1.0);
  assert.equal(byId.get('garden')?.width, 1.6);
  assert.equal(byId.get('terrace')?.width, 1.2);
  assert.equal(DEFAULT_HALL.cells[DEFAULT_HALL.blockedDoor.wallCell], 'wall');
  assert.equal(DEFAULT_HALL.blockedDoor.label.toLowerCase(), 'no way out');
  assert.equal(byId.has('store'), false);
});

test('hallRoute never crosses smoke, never uses a closed exit, and never routes to the store room across every cell and every mix of closed exits', () => {
  const exitIds = DEFAULT_HALL.exits.map((e) => e.id);
  const validExitCells = new Map(DEFAULT_HALL.exits.map((e) => [e.id, e.cell]));

  // All 16 subsets of closed exits across all 70 cells
  for (let mask = 0; mask < (1 << exitIds.length); mask++) {
    const closed = exitIds.filter((_, idx) => (mask & (1 << idx)) !== 0);
    const closedSet = new Set(closed);

    for (let cell = 0; cell < DEFAULT_HALL.cells.length; cell++) {
      const r = hallRoute(cell, [], closed, DEFAULT_HALL);
      if (!isWalkable(cell, DEFAULT_HALL) || closed.length === exitIds.length) {
        assert.equal(r.kind, 'stay');
        continue;
      }
      assert.equal(r.kind, 'go');
      assert.equal(closedSet.has(r.exitId), false);
      assert.notEqual(r.exitId, DEFAULT_HALL.blockedDoor.id);
      assert.equal(r.path[0], cell);
      assert.equal(r.path[r.path.length - 1], validExitCells.get(r.exitId));
      for (const stepCell of r.path) {
        assert.equal(DEFAULT_HALL.cells[stepCell], 'floor');
        assert.notEqual(stepCell, DEFAULT_HALL.blockedDoor.wallCell);
      }
    }
  }
});

test('hallRoute and assignExits never cross smoke across 200 random smoke & closed-exit scenarios', () => {
  const rng = makeRng(42019);
  const exitIds = DEFAULT_HALL.exits.map((e) => e.id);
  const floorCells = DEFAULT_HALL.cells
    .map((c, idx) => (c === 'floor' ? idx : -1))
    .filter((idx) => idx >= 0);

  for (let trial = 0; trial < 200; trial++) {
    const smokeCount = Math.floor(rng() * 18);
    const smoke = new Set<number>();
    for (let i = 0; i < smokeCount; i++) {
      smoke.add(floorCells[Math.floor(rng() * floorCells.length)]);
    }
    const closed = exitIds.filter(() => rng() < 0.35);
    const closedSet = new Set(closed);

    const people = new Map<number, number>();
    for (const c of floorCells) {
      if (!smoke.has(c) && rng() < 0.45) {
        people.set(c, 1 + Math.floor(rng() * 3));
      }
    }

    const assigned = assignExits(people, smoke, closed, DEFAULT_HALL);
    for (const [cell] of people.entries()) {
      const r1 = hallRoute(cell, smoke, closed, DEFAULT_HALL);
      const r2 = assigned.byCell[cell];
      assert.ok(r2, 'Every occupied cell gets an assignment');
      assert.equal(r1.kind, r2.kind);

      for (const r of [r1, r2]) {
        if (r.kind === 'go') {
          assert.equal(closedSet.has(r.exitId), false);
          assert.notEqual(r.exitId, DEFAULT_HALL.blockedDoor.id);
          for (const stepCell of r.path) {
            assert.equal(smoke.has(stepCell), false, `Trial ${trial} crossed smoke cell ${stepCell}`);
            assert.equal(DEFAULT_HALL.cells[stepCell], 'floor');
            assert.notEqual(stepCell, DEFAULT_HALL.blockedDoor.wallCell);
          }
          // Verify path adjacency (4-connected steps)
          for (let i = 1; i < r.path.length; i++) {
            const a = r.path[i - 1];
            const b = r.path[i];
            const dr = Math.abs(Math.floor(a / 10) - Math.floor(b / 10));
            const dc = Math.abs((a % 10) - (b % 10));
            assert.equal(dr + dc, 1);
          }
        } else {
          assert.equal(r.alertStaff, true);
          assert.equal(r.callEmergency, '112');
        }
      }
    }
  }
});

test('assignExits balances a dance-floor crowd across all four open exits instead of sending everyone to one door', () => {
  const people = new Map<number, number>();
  // Place 80 people in the central dance floor
  for (let row = 1; row <= 4; row++) {
    for (let col = 2; col <= 6; col++) {
      people.set(row * 10 + col, 4);
    }
  }
  const res = assignExits(people, [], [], DEFAULT_HALL);
  assert.equal(res.strandedPeople, 0);
  const totalOut = Object.values(res.counts).reduce((a, b) => a + b, 0);
  assert.equal(totalOut, 80);
  // Every open exit should get people, and no single door should get more than 45%
  for (const exit of DEFAULT_HALL.exits) {
    assert.ok(res.counts[exit.id] >= 8, `Expected exit ${exit.id} to share load, got ${res.counts[exit.id]}`);
    assert.ok(res.counts[exit.id] <= 36, `Expected exit ${exit.id} not to overload, got ${res.counts[exit.id]}`);
  }
  // Wider exits (1.6 m) should take more people than narrowest exit (1.0 m)
  assert.ok(res.counts.garden > res.counts.kitchen);
  assert.ok(res.counts.main > res.counts.kitchen);
});

test('describeClubRoute gives stage-relative directions and stays honest when trapped', () => {
  // Table 1 at (1,1) facing stage north: Garden door at (0,3) is behind on the left
  const t1 = DEFAULT_HALL.safePlaces[0].cell;
  const r = hallRoute(t1, [], ['main', 'kitchen', 'terrace'], DEFAULT_HALL);
  assert.equal(r.kind, 'go');
  const desc = describeClubRoute(t1, r, 'en', DEFAULT_HALL);
  assert.match(desc.spoken, /Garden door/i);
  assert.match(desc.spoken, /behind you on the left/i);
  assert.match(desc.spoken, /Follow the voice that says exit here/i);

  const trapped = hallRoute(t1, [], ['main', 'kitchen', 'garden', 'terrace'], DEFAULT_HALL);
  assert.equal(trapped.kind, 'stay');
  const trappedDesc = describeClubRoute(t1, trapped, 'en', DEFAULT_HALL);
  assert.match(trappedDesc.spoken, /112/);
});
