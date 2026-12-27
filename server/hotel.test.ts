import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerHotelRoutes } from './hotel';
import { UNKNOWN_ANSWER, buildAskFacts, parseAskResult, parseCoachResult, parseFloorPlan } from './hotelAi';
import type { GuestView, Layout, StaffView } from '../src/shared/building';

function startTestServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  registerHotelRoutes(app);
  return new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

async function readFirstEvent<T>(url: string): Promise<T> {
  const ac = new AbortController();
  const res = await fetch(url, { signal: ac.signal });
  assert.equal(res.status, 200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const idx = buf.indexOf('\n\n');
      if (idx !== -1) {
        const line = buf.slice(0, idx).split('\n').find((l) => l.startsWith('data: '));
        if (line) return JSON.parse(line.slice(6)) as T;
      }
    }
    throw new Error('No SSE event received');
  } finally {
    ac.abort();
    await reader.cancel().catch(() => {});
  }
}

test('practised marks guest on staff rescue list and rejects unknown tokens', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };
    const { token } = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '209', mode: 'hear' }),
      })
    ).json()) as { token: string };

    const bad = await fetch(`${base}/api/hotel/${code}/practised`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'wrong' }),
    });
    assert.equal(bad.status, 404);

    const ok = await fetch(`${base}/api/hotel/${code}/practised`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(ok.status, 200);

    const view = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(view.guests.length, 1);
    assert.equal(view.guests[0].practised, true);
  } finally {
    await close();
  }
});

test('duty helpers require staff key and auto-assign round robin to hear and stay guests without reassigning', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };

    const forbidden = await fetch(`${base}/api/hotel/${code}/duty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'bad', names: 'Ravi, Meera' }),
    });
    assert.equal(forbidden.status, 403);

    const saved = await fetch(`${base}/api/hotel/${code}/duty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, names: 'Ravi, Meera' }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(((await saved.json()) as { duty: string[] }).duty, ['Ravi', 'Meera']);

    // Join 3 guests: 209 (hear), 203 (see, will be trapped at C3), 205 (see, clear route to B)
    for (const body of [
      { room: '209', mode: 'hear' },
      { room: '203', mode: 'see' },
      { room: '205', mode: 'see' },
    ]) {
      const r = await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 201);
    }

    // Smoke at C3: 209 (hear) -> stay, 203 (see) -> stay, 205 (see) -> go to stairs B
    const smoke1 = await fetch(`${base}/api/hotel/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, zone: 'C3', on: true }),
    });
    assert.equal(smoke1.status, 200);

    const view1 = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    const byRoom1 = new Map(view1.guests.map((g) => [g.room, g]));
    assert.equal(byRoom1.get('209')?.helper, 'Ravi');
    assert.equal(byRoom1.get('203')?.helper, 'Meera');
    assert.equal(byRoom1.get('205')?.helper, null);
    assert.ok(view1.log.some((l) => l.text === 'Room 209: Ravi assigned'));
    assert.ok(view1.log.some((l) => l.text === 'Room 203: Meera assigned'));

    // Now smoke also blocks B, trapping 205 (stay): 205 gets Ravi (round robin), 209 & 203 keep theirs
    const smoke2 = await fetch(`${base}/api/hotel/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, zone: 'B', on: true }),
    });
    assert.equal(smoke2.status, 200);

    const view2 = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    const byRoom2 = new Map(view2.guests.map((g) => [g.room, g]));
    assert.equal(byRoom2.get('209')?.helper, 'Ravi');
    assert.equal(byRoom2.get('203')?.helper, 'Meera');
    assert.equal(byRoom2.get('205')?.helper, 'Ravi');
    assert.ok(view2.log.some((l) => l.text === 'Room 205: Ravi assigned'));
  } finally {
    await close();
  }
});

test('layout endpoint validates, applies per hotel, drops missing guest rooms, and refuses during an alarm', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };

    // Join rooms 201 and 212 on default layout
    const g201 = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '201', mode: 'hear' }),
      })
    ).json()) as { token: string };
    const g212 = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '212', mode: 'see' }),
      })
    ).json()) as { token: string };

    // Bad key -> 403
    const forbidden = await fetch(`${base}/api/hotel/${code}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'wrong', layout: { floor: '3', top: ['201'], bottom: [] } }),
    });
    assert.equal(forbidden.status, 403);

    // Invalid layout (duplicate rooms) -> 400
    const bad = await fetch(`${base}/api/hotel/${code}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, layout: { floor: '3', top: ['201', '201'], bottom: [] } }),
    });
    assert.equal(bad.status, 400);

    // Valid custom 5-column layout keeping 201 and dropping 212
    const nextLayout: Layout = {
      floor: '3',
      top: ['201', '302', '', '304', '305'],
      bottom: ['306', '307', '308'],
    };
    const ok = await fetch(`${base}/api/hotel/${code}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, layout: nextLayout }),
    });
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as { layout: Layout; removed: string[] };
    assert.deepEqual(body.layout.bottom, ['306', '307', '308', '', '']);
    assert.deepEqual(body.removed, ['212']);

    // Staff and remaining guest views carry the new layout; removed guest token is 404
    const staff = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(staff.layout.floor, '3');
    assert.deepEqual(staff.guests.map((g) => g.room), ['201']);

    const guest = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${g201.token}`);
    assert.equal(guest.layout.floor, '3');
    assert.deepEqual(guest.layout.top, ['201', '302', '', '304', '305']);

    const removedCheck = await fetch(`${base}/api/hotel/${code}/practised`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: g212.token }),
    });
    assert.equal(removedCheck.status, 404);

    // During an alarm, both /layout and /plan are refused
    await fetch(`${base}/api/hotel/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, zone: 'A', on: true }),
    });
    const duringAlarmLayout = await fetch(`${base}/api/hotel/${code}/layout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, layout: nextLayout }),
    });
    assert.equal(duringAlarmLayout.status, 409);

    const duringAlarmPlan = await fetch(`${base}/api/hotel/${code}/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, imageBase64: 'AAAA' }),
    });
    assert.equal(duringAlarmPlan.status, 409);
  } finally {
    await close();
  }
});

test('ask refuses during an alarm, validates input, and enforces 10 questions per 10 minutes per guest', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };
    const g1 = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '209', mode: 'hear' }),
      })
    ).json()) as { token: string };
    const g2 = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '203', mode: 'hear' }),
      })
    ).json()) as { token: string };

    // Unknown token -> 404
    const noGuest = await fetch(`${base}/api/hotel/${code}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'bad', audioBase64: 'AAAA', mimeType: 'audio/webm', lang: 'en' }),
    });
    assert.equal(noGuest.status, 404);

    // Exhaust 10 calls for guest 1 (using invalid mime so we do not depend on GEMINI_API_KEY)
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`${base}/api/hotel/${code}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: g1.token, audioBase64: 'AAAA', mimeType: 'text/plain', lang: 'en' }),
      });
      assert.equal(r.status, 400);
    }
    const eleventh = await fetch(`${base}/api/hotel/${code}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: g1.token, audioBase64: 'AAAA', mimeType: 'audio/webm', lang: 'en' }),
    });
    assert.equal(eleventh.status, 429);

    // Guest 2 still has their own quota
    const g2Res = await fetch(`${base}/api/hotel/${code}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: g2.token, audioBase64: 'AAAA', mimeType: 'text/plain', lang: 'en' }),
    });
    assert.equal(g2Res.status, 400);

    // During an alarm, /ask refuses with 409 and a clear message
    await fetch(`${base}/api/hotel/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, zone: 'A', on: true }),
    });
    const duringAlarm = await fetch(`${base}/api/hotel/${code}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: g2.token, audioBase64: 'AAAA', mimeType: 'audio/webm', lang: 'en' }),
    });
    assert.equal(duringAlarm.status, 409);
    const errBody = (await duringAlarm.json()) as { error: string };
    assert.match(errBody.error, /alarm/i);
  } finally {
    await close();
  }
});

test('coach requires staff key and returns a clear message when there is no drill report', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };

    const forbidden = await fetch(`${base}/api/hotel/${code}/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'bad' }),
    });
    assert.equal(forbidden.status, 403);

    const noReport = await fetch(`${base}/api/hotel/${code}/coach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    assert.equal(noReport.status, 400);
    const body = (await noReport.json()) as { error: string };
    assert.match(body.error, /drill report/i);
  } finally {
    await close();
  }
});

test('hotelAi parsers validate floor plans, cap ask answers to 40 words, and enforce 3 coach points', () => {
  const goodPlan = parseFloorPlan(JSON.stringify({ readable: true, floor: '4', top: ['401', '402'], bottom: ['403'] }));
  assert.equal(goodPlan.readable, true);
  assert.deepEqual(goodPlan.bottom, ['403', '']);

  const badPlan = parseFloorPlan(JSON.stringify({ readable: true, floor: '4', top: ['401', '401'], bottom: [] }));
  assert.equal(badPlan.readable, false);
  assert.match(badPlan.problem, /duplicate/i);

  const facts = buildAskFacts('302', { floor: '3', top: ['301', '302', '', '304', '305'], bottom: ['306', '307', '308', '309', '310'] }, 'en');
  assert.match(facts, /Guest room: 302/);
  assert.match(facts, /doors to pass: 2/);
  assert.match(facts, /Do not use the lift/);
  assert.match(facts, /112/);

  const longWords = Array.from({ length: 50 }, (_, i) => `word${i}`).join(' ');
  const capped = parseAskResult(JSON.stringify({ heard: 'How many doors?', answer: longWords }));
  assert.equal(capped.heard, 'How many doors?');
  assert.equal(capped.answer.split(' ').length, 40);
  assert.equal(parseAskResult('not json').answer, UNKNOWN_ANSWER);

  assert.deepEqual(parseCoachResult(JSON.stringify({ points: ['A', 'B', 'C', 'D'] })), ['A', 'B', 'C']);
  assert.equal(parseCoachResult(JSON.stringify({ points: ['Only one'] })), null);
});
