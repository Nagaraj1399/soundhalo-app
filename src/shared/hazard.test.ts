import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LAYOUT } from './building';
import {
  QUAKE_HOLD_MS,
  describeHazard,
  hazardRoute,
  validateTsunamiPlan,
} from './hazard';

test('tsunami upper floor uses nearest smoke-free stairs and exact spoken wording', () => {
  // Room 209 is column 3 (bottom row): facing corridor (north), stairs A (left) passes 2 doors (208, 207)
  const route = hazardRoute('tsunami', '209', [], DEFAULT_LAYOUT, {
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  assert.equal(route.kind, 'go');
  assert.equal(route.exit, 'A');
  assert.equal(route.side, 'left');
  assert.equal(route.doors, 2);

  const infoEn = describeHazard({
    hazard: 'tsunami',
    route,
    lang: 'en',
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  assert.equal(infoEn.goingUp, true);
  assert.equal(infoEn.phase, 'evacuate');
  assert.equal(
    infoEn.spoken,
    'Tsunami warning. Go up, not down. Turn left from your door. Pass 2 doors. Stairs A. Go up to floor 5.',
  );

  const infoHi = describeHazard({
    hazard: 'tsunami',
    route,
    lang: 'hi',
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  assert.equal(infoHi.goingUp, true);
  assert.ok(infoHi.spoken.includes('सुनामी'));
  assert.ok(infoHi.spoken.includes('5'));
});

test('tsunami high ground directs guest to clear stairs and staff lead text', () => {
  // Block stairs A so room 209 routes right to stairs B
  const route = hazardRoute('tsunami', '209', ['A'], DEFAULT_LAYOUT, {
    tsunamiPlan: { kind: 'high_ground', place: 'Hilltop school behind the road' },
  });
  assert.equal(route.kind, 'go');
  assert.equal(route.exit, 'B');
  const info = describeHazard({
    hazard: 'tsunami',
    route,
    lang: 'en',
    tsunamiPlan: { kind: 'high_ground', place: 'Hilltop school behind the road' },
  });
  assert.equal(info.goingUp, false);
  assert.ok(info.spoken.includes('Staff will lead you to Hilltop school behind the road.'));
  assert.ok(info.steps.includes('Staff will lead you to Hilltop school behind the road'));
});

test('tsunami keeps guests who cannot use stairs at their door', () => {
  const route = hazardRoute('tsunami', '209', [], DEFAULT_LAYOUT, {
    noStairs: true,
    refuges: ['A', 'B'],
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  assert.equal(route.kind, 'stay');
  const info = describeHazard({
    hazard: 'tsunami',
    route,
    lang: 'en',
    noStairs: true,
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  assert.equal(info.phase, 'stay');
  assert.ok(info.spoken.includes('Stay at your door'));
  assert.ok(info.spoken.includes('Staff are coming'));
});

test('earthquake holds for 45 seconds then gives ordinary stair route without lift', () => {
  const route = hazardRoute('earthquake', '209', [], DEFAULT_LAYOUT);
  assert.equal(route.kind, 'go');

  const holdStart = describeHazard({ hazard: 'earthquake', route, lang: 'en', elapsedMs: 0 });
  assert.equal(holdStart.phase, 'quake_hold');
  assert.equal(holdStart.holdSecondsLeft, 45);
  assert.equal(holdStart.spoken, 'Drop. Cover your head. Hold on until the shaking stops.');

  const holdMid = describeHazard({ hazard: 'earthquake', route, lang: 'hi', elapsedMs: 20_000 });
  assert.equal(holdMid.phase, 'quake_hold');
  assert.equal(holdMid.holdSecondsLeft, 25);
  assert.ok(holdMid.spoken.includes('भूकंप'));

  const afterHold = describeHazard({ hazard: 'earthquake', route, lang: 'en', elapsedMs: QUAKE_HOLD_MS });
  assert.equal(afterHold.phase, 'evacuate');
  assert.equal(afterHold.holdSecondsLeft, 0);
  assert.ok(afterHold.spoken.includes('Do not use the lift'));
  assert.ok(afterHold.spoken.includes('Stairs A'));
});

test('validateTsunamiPlan accepts upper floor, high ground, and null, and rejects empty text', () => {
  assert.deepEqual(validateTsunamiPlan({ kind: 'upper_floor', floor: ' 5 ' }), {
    ok: true,
    plan: { kind: 'upper_floor', floor: '5' },
  });
  assert.deepEqual(validateTsunamiPlan({ kind: 'high_ground', place: ' Fort hill ' }), {
    ok: true,
    plan: { kind: 'high_ground', place: 'Fort hill' },
  });
  assert.deepEqual(validateTsunamiPlan(null), { ok: true, plan: null });
  assert.equal(validateTsunamiPlan({ kind: 'upper_floor', floor: '   ' }).ok, false);
  assert.equal(validateTsunamiPlan({ kind: 'high_ground', place: '' }).ok, false);
});

test('no hazard copy contains long dashes', () => {
  const route = hazardRoute('tsunami', '209', [], DEFAULT_LAYOUT, {
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
  });
  for (const h of ['fire', 'tsunami', 'earthquake'] as const) {
    for (const lang of ['en', 'hi'] as const) {
      const a = describeHazard({ hazard: h, route, lang, elapsedMs: 0, tsunamiPlan: { kind: 'upper_floor', floor: '5' } });
      const b = describeHazard({ hazard: h, route, lang, elapsedMs: 50_000, tsunamiPlan: { kind: 'high_ground', place: 'Hill' } });
      const text = [a.heading, a.banner, a.spoken, ...a.steps, b.heading, b.banner, b.spoken, ...b.steps].join(' ');
      assert.equal(/[—–]/.test(text), false);
    }
  }
});
