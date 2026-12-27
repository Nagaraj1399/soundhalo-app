import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlan, helpMessage, spokenAlarm, splitRoute } from './safety';

test('a dictated route becomes ordered steps', () => {
  assert.deepEqual(splitRoute('Right from the door, pass four doors then stairs on the left. Go down two floors.'), [
    'Right from the door', 'Pass four doors', 'Stairs on the left', 'Go down two floors',
  ]);
});
test('bad saved data cannot break the alarm screen', () => {
  for (const v of [null, 4, 'x', { route: 'no' }, { route: [1, null, ' a '] }]) assert.ok(cleanPlan(v).route.length <= 1);
  assert.equal(cleanPlan({ contactPhone: '12' }).contactPhone, '');
  assert.equal(cleanPlan({ contactPhone: '+91 98765 43210' }).contactPhone, '+919876543210');
});
test('the alarm speaks the saved steps, and never invents a route', () => {
  const plan = cleanPlan({ route: ['Turn right', 'Stairs on the left'] });
  assert.match(spokenAlarm(plan), /1\. Turn right\. 2\. Stairs on the left\./);
  assert.match(spokenAlarm(cleanPlan({})), /No way out is saved/);
});
test('the help message says where, and what the guest needs', () => {
  assert.match(helpMessage(cleanPlan({ mode: 'hear', place: 'Hotel A, room 204' })), /blind.*Hotel A, room 204/);
  assert.match(helpMessage(cleanPlan({})), /deaf/);
});
