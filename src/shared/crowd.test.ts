import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clubDemoSmokeAt,
  createCrowdSimulation,
  runFullSimulation,
  snapshotCrowd,
  stepCrowd,
} from './crowd';
import { DEFAULT_HALL } from './hall';

test('clubDemoSmokeAt starts fire near stage at t=0 and spreads smoke to Main door at t=12s', () => {
  const s0 = clubDemoSmokeAt(0);
  const s10 = clubDemoSmokeAt(10);
  const s12 = clubDemoSmokeAt(12);
  const mainCell = DEFAULT_HALL.exits.find((e) => e.id === 'main')!.cell;

  assert.equal(s0.length, 2);
  assert.deepEqual(s0, s10);
  assert.equal(s0.includes(mainCell), false);
  assert.equal(s12.includes(mainCell), true);
});

test('both runs start with identical seeded people, positions, and speeds', () => {
  const a = createCrowdSimulation('without', { count: 80, seed: 202604 });
  const b = createCrowdSimulation('with', { count: 80, seed: 202604 });
  assert.equal(a.agents.length, 80);
  assert.equal(b.agents.length, 80);

  for (let i = 0; i < 80; i++) {
    assert.equal(a.agents[i].x, b.agents[i].x);
    assert.equal(a.agents[i].z, b.agents[i].z);
    assert.equal(a.agents[i].maxSpeed, b.agents[i].maxSpeed);
    assert.equal(a.agents[i].role, b.agents[i].role);
  }
});

test('both deterministic runs evacuate all 80 people cleanly and report real timings', () => {
  const withoutRes = runFullSimulation('without', { count: 80, seed: 202604, maxSeconds: 120 });
  const withRes = runFullSimulation('with', { count: 80, seed: 202604, maxSeconds: 120 });

  assert.equal(withoutRes.outCount, 80);
  assert.equal(withRes.outCount, 80);
  assert.ok(withoutRes.allOutAt !== null && withoutRes.allOutAt > 12);
  assert.ok(withRes.allOutAt !== null && withRes.allOutAt > 8);

  // Verify determinism across repeated runs
  const withRes2 = runFullSimulation('with', { count: 80, seed: 202604, maxSeconds: 120 });
  assert.equal(withRes.allOutAt, withRes2.allOutAt);
  assert.deepEqual(withRes.exitedByDoor, withRes2.exitedByDoor);

  // In 'with' mode, all 4 doors share load before Main door smokes at 12s
  assert.ok(withRes.exitedByDoor.garden > 10);
  assert.ok(withRes.exitedByDoor.terrace > 10);
  assert.ok(withRes.exitedByDoor.kitchen > 5);
});

test('snapshots at 2, 10, 16, and 30 s show realistic queue buildup without SoundHalo and balanced evacuation with SoundHalo', () => {
  const simW = createCrowdSimulation('without', { count: 80, seed: 202604 });
  const simS = createCrowdSimulation('with', { count: 80, seed: 202604 });

  const checkpoints = [2, 10, 16, 30];
  let prev = 0;
  for (const t of checkpoints) {
    stepCrowd(simW, t - prev);
    stepCrowd(simS, t - prev);
    prev = t;

    const snapW = snapshotCrowd(simW);
    const snapS = snapshotCrowd(simS);
    assert.equal(snapW.total, 80);
    assert.equal(snapS.total, 80);

    if (t === 10) {
      // Before Main door smokes, 'without' has piled a larger queue at Main door
      assert.ok(
        snapW.queues.main > snapS.queues.main,
        `Expected bigger Main door queue without SoundHalo at 10s (without=${snapW.queues.main}, with=${snapS.queues.main})`,
      );
    }
    if (t === 16) {
      // By 16s, more people are already out with SoundHalo
      assert.ok(
        snapS.outCount > snapW.outCount,
        `Expected more people out with SoundHalo at 16s (without=${snapW.outCount}, with=${snapS.outCount})`,
      );
    }
  }
});
