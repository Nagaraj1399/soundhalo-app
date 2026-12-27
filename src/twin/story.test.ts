import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LAYOUT, findRoute, spokenRoute } from '../shared/building';
import { HALF_CORR, xToZone } from './geometry';
import { STORY_DURATION, storySoundCues, storyStateAt } from './story';

test('escape story timeline matches required timestamps, poses, and real route captions', () => {
  const f0 = storyStateAt(0, DEFAULT_LAYOUT);
  assert.equal(f0.caption, 'Room 209. A blind guest is asleep.');
  assert.equal(f0.guest.pose, 'asleep');
  assert.deepEqual(f0.smoke, []);
  assert.equal(f0.cameraBeat, 'high');

  const f6 = storyStateAt(6, DEFAULT_LAYOUT);
  assert.equal(f6.caption, 'Fire at stairs A. The map on the wall cannot help her.');
  assert.deepEqual(f6.smoke, ['A']);
  assert.equal(f6.cameraBeat, 'bed');

  const f9 = storyStateAt(9, DEFAULT_LAYOUT);
  const expectedB = spokenRoute(findRoute('209', ['A'], DEFAULT_LAYOUT), false, 'en');
  assert.equal(f9.caption, expectedB);
  assert.equal(f9.guest.pose, 'sitting_up');
  assert.equal(f9.phoneLit, true);

  const f15 = storyStateAt(15.5, DEFAULT_LAYOUT);
  assert.equal(f15.guest.pose, 'rail_walk');
  assert.equal(f15.cameraBeat, 'shoulder');
  assert.ok(f15.soundOrigin !== null);

  const f19 = storyStateAt(19, DEFAULT_LAYOUT);
  const expectedChanged = spokenRoute(findRoute('209', ['A', 'C5'], DEFAULT_LAYOUT), true, 'en');
  assert.equal(f19.caption, expectedChanged);
  assert.equal(f19.guest.pose, 'listening');
  assert.deepEqual(f19.smoke, ['A', 'C5']);

  const f25 = storyStateAt(25, DEFAULT_LAYOUT);
  assert.equal(f25.caption, 'The hotel desk knows she is there.');
  assert.equal(f25.guest.pose, 'window_wait');
  assert.equal(f25.doorOpen, 0);
  assert.equal(f25.cameraBeat, 'window');

  const f28 = storyStateAt(28, DEFAULT_LAYOUT);
  assert.equal(f28.staff.visible, true);
  assert.equal(f28.cleared, true);
  assert.ok(!f28.smoke.includes('C5'), 'C5 smoke must be cleared before staff walks through');

  const f33 = storyStateAt(33, DEFAULT_LAYOUT);
  assert.equal(f33.title, 'Hear your way out.');
  assert.equal(f33.safeTick, true);
  assert.equal(xToZone(f33.guest.x, DEFAULT_LAYOUT), 'B');
  assert.equal(xToZone(f33.staff.x, DEFAULT_LAYOUT), 'B');
});

test('nobody ever walks through a smoky zone at any point in the 34-second story', () => {
  for (let i = 0; i <= STORY_DURATION * 4; i++) {
    const t = i / 4;
    const f = storyStateAt(t, DEFAULT_LAYOUT);

    // When guest is in the corridor or stairs, her zone must never contain smoke
    if (Math.abs(f.guest.z) <= HALF_CORR) {
      const gz = xToZone(f.guest.x, DEFAULT_LAYOUT);
      assert.ok(
        !f.smoke.includes(gz),
        `Guest entered smoky zone ${gz} at t=${t}s (smoke=${f.smoke.join(',')})`,
      );
    }

    // When staff is visible, staff must never occupy a smoky zone
    if (f.staff.visible) {
      const sz = xToZone(f.staff.x, DEFAULT_LAYOUT);
      assert.ok(
        !f.smoke.includes(sz),
        `Staff entered smoky zone ${sz} at t=${t}s (smoke=${f.smoke.join(',')})`,
      );
    }
  }
});

test('story sound cues fire in chronological order with right-side chime for room 209', () => {
  const cues = storySoundCues(DEFAULT_LAYOUT);
  assert.ok(cues.length >= 6);
  for (let i = 1; i < cues.length; i++) {
    assert.ok(cues[i].at > cues[i - 1].at);
  }
  const chime = cues.find((c) => c.kind === 'chime');
  assert.equal(chime?.side, 'right');
});
