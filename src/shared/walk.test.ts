import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LAYOUT, type Layout } from './building';
import {
  createWalk,
  fireChimePos,
  relativeSoundPos,
  resetForNextExit,
  stepForward,
  targetChimePos,
  turnLeft,
  turnRight,
  walkCueText,
} from './walk';

test('top and bottom rooms start facing the corridor with the stairs chime on the true ear', () => {
  // Room 209 (bottom row, col 3): facing N, stairs A is on the left (-x), stairs B is on the right (+x)
  const w209 = createWalk('209', DEFAULT_LAYOUT, 'A');
  assert.equal(w209.heading, 'N');
  assert.ok(targetChimePos(w209).x < 0, 'stairs A should be on left ear from 209');

  const w209B = createWalk('209', DEFAULT_LAYOUT, 'B');
  assert.ok(targetChimePos(w209B).x > 0, 'stairs B should be on right ear from 209');

  // Room 203 (top row, col 3): facing S, stairs A is on the right (+x), stairs B is on the left (-x)
  const w203 = createWalk('203', DEFAULT_LAYOUT, 'A');
  assert.equal(w203.heading, 'S');
  assert.ok(targetChimePos(w203).x > 0, 'stairs A should be on right ear from 203');

  const w203B = createWalk('203', DEFAULT_LAYOUT, 'B');
  assert.ok(targetChimePos(w203B).x < 0, 'stairs B should be on left ear from 203');
});

test('stepping into the corridor wall produces a wall thud without moving', () => {
  const w = createWalk('209', DEFAULT_LAYOUT, 'A');
  const hit = stepForward(w);
  assert.equal(hit.event, 'wall');
  assert.equal(hit.state.column, 3);
  assert.equal(hit.state.atDoor, true);
  assert.match(walkCueText(hit, 'en'), /Wall ahead/);
});

test('walking from room 209 to stairs A then back to door and to stairs B passes true doors on true sides', () => {
  let w = createWalk('209', DEFAULT_LAYOUT, 'A');
  w = turnLeft(w); // now facing W (towards stairs A)
  assert.equal(w.heading, 'W');
  const chimeAhead = targetChimePos(w);
  assert.ok(chimeAhead.z < 0, 'stairs A should be ahead (-z)');
  assert.ok(Math.abs(chimeAhead.x) < Math.abs(chimeAhead.z), 'stairs A is mostly straight ahead from doorway');

  // Step 1 -> col 2: door 208 is on the left, and now in corridor center stairs A is dead ahead (x === 0)
  const s1 = stepForward(w);
  assert.equal(targetChimePos(s1.state).x, 0);
  assert.ok(targetChimePos(s1.state).z < 0);
  assert.equal(s1.event, 'step');
  assert.equal(s1.passedDoor?.room, '208');
  assert.equal(s1.passedDoor?.side, 'left');
  assert.ok(s1.passedDoor!.relPos.x < 0);
  assert.equal(walkCueText(s1, 'en'), 'Door 208 on your left.');

  // Step 2 -> col 1: door 207 is on the left
  const s2 = stepForward(s1.state);
  assert.equal(s2.event, 'step');
  assert.equal(s2.passedDoor?.room, '207');
  assert.equal(s2.passedDoor?.side, 'left');

  // Step 3 -> col 0: reached stairs A
  const s3 = stepForward(s2.state);
  assert.equal(s3.event, 'reached_target');
  assert.equal(s3.reachedExit, 'A');
  assert.equal(s3.state.foundA, true);
  assert.equal(s3.state.foundB, false);
  assert.equal(walkCueText(s3, 'en'), 'You reached stairs A.');

  // Reset to door for stairs B
  let wB = resetForNextExit(s3.state);
  assert.equal(wB.column, 3);
  assert.equal(wB.atDoor, true);
  assert.equal(wB.target, 'B');
  wB = turnRight(wB); // now facing E (towards stairs B)
  assert.equal(wB.heading, 'E');

  // Step 1 -> col 4: door 210 on the right
  const b1 = stepForward(wB);
  assert.equal(b1.passedDoor?.room, '210');
  assert.equal(b1.passedDoor?.side, 'right');
  assert.ok(b1.passedDoor!.relPos.x > 0);
  assert.equal(walkCueText(b1, 'en'), 'Door 210 on your right.');

  const b2 = stepForward(b1.state);
  assert.equal(b2.passedDoor?.room, '211');
  const b3 = stepForward(b2.state);
  assert.equal(b3.passedDoor?.room, '212');
  const b4 = stepForward(b3.state);
  assert.equal(b4.event, 'completed');
  assert.equal(b4.reachedExit, 'B');
  assert.equal(b4.state.foundA, true);
  assert.equal(b4.state.foundB, true);
});

test('walking from room 207 east reports Door 208 on your right', () => {
  const w = turnRight(createWalk('207', DEFAULT_LAYOUT, 'B'));
  const step = stepForward(w);
  assert.equal(step.passedDoor?.room, '208');
  assert.equal(step.passedDoor?.side, 'right');
  assert.equal(walkCueText(step, 'en'), 'Door 208 on your right.');
});

test('empty cell on own side falls back to opposite door on the opposite ear', () => {
  const layout: Layout = {
    floor: '3',
    top: ['301', '302', '', '304', '305'],
    bottom: ['306', '307', '308', '309', '310'],
  };
  // Room 302 (top, col 2) turns left -> faces E -> steps into col 3 where top[2] is '' and bottom[2] is '308'
  const w = turnLeft(createWalk('302', layout, 'B'));
  const step = stepForward(w);
  assert.equal(step.passedDoor?.room, '308');
  assert.equal(step.passedDoor?.side, 'right'); // facing E, bottom row is on the right
});

test('walking to the wrong stairs reports wrong_stairs without completing', () => {
  let w = turnRight(createWalk('206', DEFAULT_LAYOUT, 'A')); // facing W? Wait: 206 is top, facing S; turnLeft faces E (stairs B)
  w = turnLeft(createWalk('206', DEFAULT_LAYOUT, 'A'));
  const res = stepForward(w);
  assert.equal(res.event, 'wrong_stairs');
  assert.equal(res.reachedExit, 'B');
  assert.equal(res.state.foundA, false);
});

test('relativeSoundPos and fireChimePos place left on -x and right on +x', () => {
  assert.ok(fireChimePos('left').x < 0);
  assert.ok(fireChimePos('right').x > 0);
  const behind = relativeSoundPos({ x: 3, z: 0, heading: 'E' }, { x: 1, z: 0 });
  assert.equal(behind.x, 0);
  assert.ok(behind.z > 0, 'source behind listener has +z');
});
