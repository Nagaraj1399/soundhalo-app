import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO } from '../src/shared/burn';
import { parseLook, parsePlan } from './clubEyes';

const rows = Array.from({ length: 10 }, (_, i) => DEMO.squares.slice(i * 10, i * 10 + 10));
const doors = [{ name: 'Main', row: 6, column: 9, side: 'east', width_metres: 1.6 }];
test('a plan that Gemini read well becomes a club that can burn', () => {
  const r = parsePlan(JSON.stringify({ readable: true, rows, doors, problem: '' }));
  assert.equal(r.readable, true); assert.equal(r.plan!.doors[0].cell, 69); assert.equal(r.plan!.staff, 14);
});
test('a bad plan is refused in words: no doors, a door in a wall, wrong size, not a plan, not JSON', () => {
  for (const bad of [{ readable: true, rows, doors: [] }, { readable: true, rows, doors: [{ ...doors[0], row: 0, column: 0 }] }, { readable: true, rows: rows.slice(1), doors }, { readable: true, rows, doors: [{ ...doors[0], row: 40 }] }, { readable: false, problem: 'This is a cat.' }]) {
    const r = parsePlan(JSON.stringify(bad)); assert.equal(r.plan, null); assert.ok(r.problem.length > 5);
  }
  assert.equal(parsePlan('nonsense').plan, null);
  // A door read on the outer wall is moved to the open floor beside it
  const box = ['##########', ...Array.from({ length: 8 }, () => '#........#'), '##########'];
  const r = parsePlan(JSON.stringify({ readable: true, rows: box, doors: [{ name: 'Exit', row: 4, column: 9, side: 'east' }] }));
  assert.equal(r.plan!.doors[0].cell, 48);
});
test('an exit is never called clear when the answer is broken', () => {
  assert.equal(parseLook('oops').exit, 'cannot tell');
  assert.equal(parseLook(JSON.stringify({ exit: 'probably fine', smoke: 'no', why: '' })).exit, 'cannot tell');
  assert.deepEqual(parseLook(JSON.stringify({ exit: 'blocked', smoke: 'no', why: 'Boxes in front of the door.' })), { exit: 'blocked', smoke: 'no', why: 'Boxes in front of the door.' });
});
