import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHeardSpeech } from './conversation';

test('clear speech keeps the words and at most three replies', () => {
  const h = parseHeardSpeech(JSON.stringify({ clear: true, language: 'Hindi', original: 'खाना आ गया', english: 'Your food is here', replies: ['a', 'b', 'c', 'd', 7] }));
  assert.equal(h.english, 'Your food is here');
  assert.deepEqual(h.replies, ['a', 'b', 'c']);
});

test('unclear or empty speech never shows a guess', () => {
  assert.equal(parseHeardSpeech('{"clear":false,"english":"maybe food"}').english, '');
  assert.equal(parseHeardSpeech('{"clear":true,"original":"","english":""}').clear, false);
  assert.throws(() => parseHeardSpeech('not json'));
});
