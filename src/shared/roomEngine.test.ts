import assert from 'node:assert/strict';
import test from 'node:test';
import { AlertGate, matchTaught, pickDetection, teach } from './roomEngine';

test('fire beats a louder knock, and weak scores are ignored', () => {
  assert.equal(pickDetection([{ label: 'Knock', score: 0.95 }, { label: 'Fire alarm', score: 0.4 }])?.sound, 'fire');
  assert.equal(pickDetection([{ label: 'Fire alarm', score: 0.4 }, { label: 'Knock', score: 0.95 }])?.sound, 'fire');
  assert.equal(pickDetection([{ label: 'Knock', score: 0.2 }, { label: 'Speech', score: 0.99 }]), null);
});

test('fire needs three windows in a row, a knock needs one', () => {
  const g = new AlertGate();
  const fire = { sound: 'fire' as const, label: 'Fire alarm', confidence: 0.8 };
  const door = { sound: 'door' as const, label: 'Knock', confidence: 0.8 };
  assert.equal(g.push(fire, 0), false);
  assert.equal(g.push(null, 500), false);
  assert.equal(g.push(fire, 1000), false);
  assert.equal(g.push(fire, 1250), false);
  assert.equal(g.push(fire, 1500), true);
  assert.equal(g.push(door, 2000), true);
  assert.equal(g.push(door, 2500), false, 'cooldown');
  assert.equal(g.push(door, 12500), true, 'after cooldown');
});

test('teaching accepts alike samples, rejects mixed ones, and matches only that sound', () => {
  const bell = (n: number) => [1, 0.1 + n * 0.01, 0, 0];
  const t = teach('Gate bell', [0, 1, 2, 3, 4].map(bell));
  assert.equal(matchTaught([1, 0.12, 0, 0], [t])?.name, 'Gate bell');
  assert.equal(matchTaught([0, 0, 1, 0.3], [t]), null);
  assert.throws(() => teach('Mixed', [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0], [1, 0, 0]]), /too different/);
  assert.throws(() => teach('Few', [[1, 0]]), /Record 5/);
});
