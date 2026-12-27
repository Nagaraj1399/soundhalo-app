import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { createRateLimiter, parseExitMap, registerExitMapRoutes } from './exitMap';

test('parseExitMap validates and caps steps and lengths', () => {
  const longStep = 'Turn left out of room 209 and keep walking past the corridor doors until you reach the stairs at the very end';
  const raw = JSON.stringify({
    readable: true,
    steps: Array.from({ length: 10 }, (_, i) => (i === 0 ? longStep : `Step ${i + 1}`)),
    missing: '',
  });
  const parsed = parseExitMap(raw);
  assert.equal(parsed.readable, true);
  assert.equal(parsed.steps.length, 8);
  assert.equal(parsed.steps[0].length, 90);
  assert.equal(parsed.missing, '');
});

test('parseExitMap marks unreadable or malformed responses clearly', () => {
  assert.deepEqual(
    parseExitMap(JSON.stringify({ readable: false, steps: ['Ignored'], missing: 'Room 209 is cut off' })),
    { readable: false, steps: [], missing: 'Room 209 is cut off' }
  );
  const bad = parseExitMap('not json');
  assert.equal(bad.readable, false);
  assert.deepEqual(bad.steps, []);
  assert.ok(bad.missing.length > 0);
});

test('rate limiter allows 10 requests per 10 minutes per IP and blocks the 11th', () => {
  const allow = createRateLimiter(10, 600_000);
  const t0 = 1_000_000;
  for (let i = 0; i < 10; i++) assert.equal(allow('1.2.3.4', t0 + i), true);
  assert.equal(allow('1.2.3.4', t0 + 10), false);
  assert.equal(allow('5.6.7.8', t0 + 10), true);
  assert.equal(allow('1.2.3.4', t0 + 600_001), true);
});

test('POST /api/exit-map validates inputs and enforces 10 per 10 min rate limit', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  registerExitMapRoutes(app);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}/api/exit-map`;
  try {
    const noRoom = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'AAAA', room: '' }),
    });
    assert.equal(noRoom.status, 400);

    const noImg = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: '', room: '209' }),
    });
    assert.equal(noImg.status, 400);

    // Exhaust the remaining 8 calls out of 10
    for (let i = 0; i < 8; i++) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: '', room: '209' }),
      });
      assert.equal(r.status, 400);
    }

    const limited = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'AAAA', room: '209' }),
    });
    assert.equal(limited.status, 429);
  } finally {
    await new Promise<void>((res) => server.close(() => res()));
  }
});
