import assert from 'node:assert/strict';
import test from 'node:test';
import { burn, GUESTS, makeRng, randomFire, STAFF, STAIRS, trapClub, type Fire } from './burn';
import { checkBoxes, DEADLY, hunt, kindOf } from './hunt';

const club = trapClub();
const fires = (n: number, seed = 3) => { const r = makeRng(seed); return Array.from({ length: n }, () => randomFire(r, club)); };

test('nobody appears or disappears: out plus caught is everybody, for 300 fires and every guide', () => {
  for (const f of fires(300)) for (const g of ['none', 'mains', 'boxes'] as const) {
    const r = burn(club, f, g);
    assert.ok(Math.abs(r.out + r.caught - GUESTS - STAFF) < 0.6, JSON.stringify({ f, g, r }));
  }
});
test('the same fire always gives the same result', () => {
  for (const f of fires(20)) assert.deepEqual(burn(club, f, 'boxes'), burn(club, f, 'boxes'));
});
test('smoke on the only stair traps the whole kitchen, and a second door frees them', () => {
  const f: Fire = { start: STAIRS, pace: 30, lean: 2, locked: null, cut: 0, dead: null };
  assert.ok(burn(club, f, 'boxes').caughtKitchen > STAFF * 0.8);
  assert.ok(burn(trapClub({ kitchenDoor: true }), f, 'boxes').caughtKitchen < STAFF * 0.3);
});
test('battery boxes are never worse on average than lights that die with the mains', () => {
  const mean = (g: 'mains' | 'boxes') => fires(400).reduce((s, f) => s + burn(club, f, g).caught, 0) / 400;
  assert.ok(mean('boxes') <= mean('mains'));
});
test('with the same 1,000 tries the learning search finds more kinds of deadly fire than random tries', () => {
  for (const seed of [11, 22, 33]) {
    const kinds = (ai: boolean) => new Set([...hunt(club, 1000, seed, ai)].filter((x) => x.result.caught >= DEADLY).map((x) => kindOf(x.fire))).size;
    assert.ok(kinds(true) > kinds(false) * 1.5);
  }
});
test('one more sensor never makes the advice of a box worse', () => {
  for (const b of checkBoxes(club, fires(300))) assert.ok(b.sureAfter >= b.sure && b.sure > 0.5);
});
