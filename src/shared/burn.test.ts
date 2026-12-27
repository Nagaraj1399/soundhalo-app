import assert from 'node:assert/strict';
import test from 'node:test';
import { burn, clubOf, DEMO, GUESTS, headcount, makeRng, planProblem, randomFire, STAFF, STAIRS, trapClub, type Fire, type Plan } from './burn';
import { checkBoxes, hunt, kindOf, trapAt } from './hunt';
import { applyRepairs, candidates, duel, exam, type Repair } from './repair';
import { burnNow, crowdFrom, fireBank } from './tonight';
import { createSeededPopulation } from './crowd';

const club = trapClub();
const fires = (n: number, seed = 3) => { const r = makeRng(seed); return Array.from({ length: n }, () => randomFire(r, club)); };

test('nobody appears or disappears: out plus trapped is everybody, for 300 fires and every guide', () => {
  for (const f of fires(300)) for (const g of ['none', 'mains', 'boxes'] as const) {
    const r = burn(club, f, g);
    assert.ok(Math.abs(r.out + r.trapped - GUESTS - STAFF) < 0.6, JSON.stringify({ f, g, r }));
    assert.ok(Math.abs(r.smoke + r.left - r.trapped) < 0.6, 'smoke and still inside are counted apart');
  }
});
test('the same fire always gives the same result', () => {
  for (const f of fires(20)) assert.deepEqual(burn(club, f, 'boxes'), burn(club, f, 'boxes'));
});
test('smoke on the only stair traps the whole kitchen, and a second door frees them', () => {
  const f: Fire = { start: STAIRS, pace: 30, lean: 2, locked: null, cut: 0, dead: null };
  assert.ok(burn(club, f, 'boxes').trappedBack > STAFF * 0.8);
  assert.ok(burn(trapClub({ kitchenDoor: true }), f, 'boxes').trappedBack < STAFF * 0.3);
});
test('battery boxes are never worse on average than lights that die with the mains', () => {
  const mean = (g: 'mains' | 'boxes') => fires(400).reduce((s, f) => s + burn(club, f, g).trapped, 0) / 400;
  assert.ok(mean('boxes') <= mean('mains'));
});
test('with the same 1,000 tries the learning search finds at least twice as many kinds of trap, and random never repeats a kind', () => {
  for (const seed of [11, 22, 33]) {
    const kinds = (ai: boolean) => { const all = [...hunt(club, 1000, seed, ai)]; if (!ai) assert.equal(new Set(all.map((x) => kindOf(x.fire))).size, 1000); return new Set(all.filter((x) => x.result.trapped >= trapAt(club)).map((x) => kindOf(x.fire))).size; };
    assert.ok(kinds(true) > kinds(false) * 2);
  }
});
test('one more sensor never makes the advice of a box worse', () => {
  for (const b of checkBoxes(club, fires(300))) assert.ok(b.sureAfter >= b.sure && b.sure > 0.5);
});
test('attacker against defender: every attack is new, it ends with an attack, and unseen fires trap people less often after the repairs', () => {
  const g = duel(DEMO, 77, 2, 500); const order: string[] = []; const repairs: Repair[] = [];
  for (let n = g.next(); !n.done; n = g.next()) { if (order.at(-1) !== n.value.do) order.push(n.value.do); if (n.value.do === 'repair') repairs.push(n.value.repair); }
  assert.deepEqual(order, ['attack', 'think', 'repair', 'attack', 'think', 'repair', 'attack']);
  assert.ok(exam(applyRepairs(DEMO, repairs), 500).traps < exam(DEMO, 500).traps / 3);
});
test('new doors only go into an outside wall, and a repaired plan can still be burned', () => {
  for (const r of candidates(DEMO)) assert.equal(planProblem(applyRepairs(DEMO, [r])), null);
  assert.match(planProblem({ ...DEMO, doors: [] })!, /door/);
  assert.match(planProblem({ ...DEMO, squares: 'x' } as Plan)!, /10 by 10/);
});
test('the cameras put every person on open floor, and a blocked door is never safer on the whole', () => {
  const plan: Plan = { ...DEMO, crowd: crowdFrom(createSeededPopulation(140, 202604), DEMO) };
  assert.equal(plan.crowd!.reduce((a, b) => a + b, 0), 140);
  plan.crowd!.forEach((n, i) => { if (n) assert.equal(plan.squares[i], '.'); });
  assert.equal(headcount(plan), 154);
  const bank = fireBank(plan);
  assert.ok(burnNow(plan, 'garden', bank).traps >= burnNow(plan, null, bank).traps);
  assert.ok(burn(clubOf(plan), bank[0], 'boxes').out > 0);
});
