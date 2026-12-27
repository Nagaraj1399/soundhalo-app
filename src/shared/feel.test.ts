import assert from 'node:assert/strict';
import test from 'node:test';
import { findRoute } from './building';
import {
  FEEL_LESSONS,
  GROUP_GAP_MS,
  INTRA_GAP_MS,
  LONG_MS,
  REPEAT_GAP_MS,
  SHORT_MS,
  VERY_LONG_MS,
  feelCycleMs,
  feelPattern,
  feelSegments,
  feelSummary,
} from './feel';

test('feelPattern encodes turn left as 1 long buzz and doors as short taps', () => {
  const r = findRoute('203', ['A']); // turn left, pass 3 doors, stairs B
  assert.ok(r.kind === 'go' && r.side === 'left' && r.doors === 3);
  const pat = feelPattern(r, false);
  assert.deepEqual(pat, [
    LONG_MS,
    GROUP_GAP_MS,
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
  ]);
});

test('feelPattern encodes turn right as 2 long buzzes and 0 doors without trailing taps', () => {
  const r = findRoute('201', ['B']); // turn right, pass 0 doors, stairs A
  assert.ok(r.kind === 'go' && r.side === 'right' && r.doors === 0);
  const pat = feelPattern(r, false);
  assert.deepEqual(pat, [LONG_MS, INTRA_GAP_MS, LONG_MS]);
});

test('feelPattern encodes stay inside as 5 short taps', () => {
  const r = findRoute('203', ['C3']);
  assert.equal(r.kind, 'stay');
  const pat = feelPattern(r, false);
  assert.deepEqual(pat, [
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
    INTRA_GAP_MS,
    SHORT_MS,
  ]);
});

test('feelPattern starts with 1 very long buzz when the way has changed', () => {
  const r = findRoute('209', ['A']); // turn right, pass 3 doors
  const pat = feelPattern(r, true);
  assert.equal(pat[0], VERY_LONG_MS);
  assert.equal(pat[1], GROUP_GAP_MS);
  assert.equal(pat[2], LONG_MS);
  assert.equal(pat[3], INTRA_GAP_MS);
  assert.equal(pat[4], LONG_MS);
});

test('feelSegments ends with repeat pause and feelCycleMs matches sum of segments', () => {
  const r = findRoute('209', []);
  const segs = feelSegments(r, false);
  assert.equal(segs[segs.length - 1].kind, 'gap');
  assert.equal(segs[segs.length - 1].ms, REPEAT_GAP_MS);
  const sum = segs.reduce((acc, s) => acc + s.ms, 0);
  assert.equal(feelCycleMs(r, false), sum);
});

test('feelSummary and FEEL_LESSONS provide clear text without long dashes', () => {
  const r = findRoute('209', ['A']);
  const summary = feelSummary(r, true);
  assert.match(summary, /Way changed: 1 very long buzz/);
  assert.match(summary, /Turn right: 2 long buzzes/);
  assert.match(summary, /Pass 3 doors: 3 short taps/);
  assert.equal(/[—–]/.test(summary), false);

  assert.equal(FEEL_LESSONS.length, 5);
  for (const lesson of FEEL_LESSONS) {
    assert.ok(lesson.pattern.length >= 1);
    assert.equal(/[—–]/.test(lesson.title + lesson.buzzWords + lesson.meaning), false);
  }
});
