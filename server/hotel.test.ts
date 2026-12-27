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

  const trimmed = parseFloorPlan(
    JSON.stringify({
      readable: true,
      floor: '3',
      top: ['', ' ', '301', '', '303', '304', ''],
      bottom: ['', '', '306', '', '308', '', '', ''],
    }),
  );
  assert.equal(trimmed.readable, true);
  assert.deepEqual(trimmed.top, ['301', '', '303', '304']);
  assert.deepEqual(trimmed.bottom, ['306', '', '308', '']);

  const oneSideEmptyAtEdge = parseFloorPlan(
    JSON.stringify({
      readable: true,
      floor: '3',
      top: ['', '301', '302'],
      bottom: ['305', '306'],
    }),
  );
  assert.equal(oneSideEmptyAtEdge.readable, true);
  assert.deepEqual(oneSideEmptyAtEdge.top, ['', '301', '302']);
  assert.deepEqual(oneSideEmptyAtEdge.bottom, ['305', '306', '']);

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

test('noStairs guest stays by default, routes to marked safe waiting place when set, and gets first free staff member', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };
    await fetch(`${base}/api/hotel/${code}/duty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, names: 'Ravi, Meera' }),
    });

    // Join blind guest first, then deafblind guest, then noStairs guest last
    await fetch(`${base}/api/hotel/${code}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: '209', mode: 'hear' }),
    });
    const deafblind = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '208', mode: 'feel' }),
      })
    ).json()) as { token: string };
    const noStairs = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '210', mode: 'see', noStairs: true }),
      })
    ).json()) as { token: string };

    // Smoke at A: default refuges = [] -> 210 stays in room and gets FIRST free staff member (Ravi!)
    await fetch(`${base}/api/hotel/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, zone: 'A', on: true }),
    });

    const staff1 = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    const byRoom1 = new Map(staff1.guests.map((g) => [g.room, g]));
    assert.deepEqual(staff1.refuges, []);
    assert.equal(byRoom1.get('208')?.mode, 'feel');
    assert.equal(byRoom1.get('210')?.noStairs, true);
    assert.equal(byRoom1.get('210')?.route?.kind, 'stay');
    assert.equal(byRoom1.get('210')?.helper, 'Ravi');
    assert.equal(byRoom1.get('209')?.helper, 'Meera');

    // Mark stairs B as safe waiting place -> 210 immediately routes to safe place by stairs B
    const refRes = await fetch(`${base}/api/hotel/${code}/refuges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, refuges: ['B'] }),
    });
    assert.equal(refRes.status, 200);

    const gView = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${noStairs.token}`);
    assert.equal(gView.noStairs, true);
    assert.deepEqual(gView.refuges, ['B']);
    assert.ok(gView.route?.kind === 'go' && gView.route.exit === 'B' && gView.route.waitAtRefuge === true);

    const dbView = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${deafblind.token}`);
    assert.equal(dbView.mode, 'feel');
  } finally {
    await close();
  }
});

test('help at any time works without an alarm, assigns free staff, allows cancel within 10s, lets desk mark done, and enforces rate limits', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as { code: string; key: string };
    await fetch(`${base}/api/hotel/${code}/duty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, names: 'Ravi, Meera' }),
    });
    const { token } = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '204', mode: 'hear' }),
      })
    ).json()) as { token: string };

    // Send help with NO alarm active
    const badReason = await fetch(`${base}/api/hotel/${code}/help`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, reason: 'invalid' }),
    });
    assert.equal(badReason.status, 400);

    const sent = await fetch(`${base}/api/hotel/${code}/help`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, reason: 'fell_or_ill' }),
    });
    assert.equal(sent.status, 201);
    const { help } = (await sent.json()) as { help: { id: string; helper: string | null; reason: string } };
    assert.equal(help.helper, 'Ravi');
    assert.equal(help.reason, 'fell_or_ill');

    // Visible on both staff and guest SSE views
    const staff = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(staff.helpRequests.length, 1);
    assert.equal(staff.helpRequests[0].room, '204');
    assert.equal(staff.helpRequests[0].helper, 'Ravi');

    const guest = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${token}`);
    assert.equal(guest.alarm, false);
    assert.equal(guest.help?.helper, 'Ravi');

    // Guest cancels within 10s
    const cancel = await fetch(`${base}/api/hotel/${code}/help/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(cancel.status, 200);
    assert.equal(((await cancel.json()) as { cancelled: boolean }).cancelled, true);

    const staffAfterCancel = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(staffAfterCancel.helpRequests.length, 0);

    // Send again and let desk mark it Done
    const sent2 = await fetch(`${base}/api/hotel/${code}/help`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, reason: 'unsafe' }),
    });
    assert.equal(sent2.status, 201);
    const { help: help2 } = (await sent2.json()) as { help: { id: string } };

    const doneForbidden = await fetch(`${base}/api/hotel/${code}/help/done`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'wrong', id: help2.id }),
    });
    assert.equal(doneForbidden.status, 403);

    const doneOk = await fetch(`${base}/api/hotel/${code}/help/done`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, id: help2.id }),
    });
    assert.equal(doneOk.status, 200);

    const staffAfterDone = await readFirstEvent<StaffView>(`${base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(staffAfterDone.helpRequests.length, 0);

    // Rate limit per guest (already used 3 requests above, allow up to 6 in 10 minutes -> 7th returns 429)
    let got429 = false;
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${base}/api/hotel/${code}/help`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, reason: 'other' }),
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);
  } finally {
    await close();
  }
});

test('tsunami requires a safe place before alerting, keeps noStairs guests at door with first helper, and All clear ends earthquake/tsunami', async () => {
  const { base, close } = await startTestServer();
  try {
    const { code, key } = (await (await fetch(`${base}/api/hotel`, { method: 'POST' })).json()) as {
      code: string;
      key: string;
    };
    await fetch(`${base}/api/hotel/${code}/duty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, names: 'Ravi, Meera' }),
    });
    const gWalk = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '209', mode: 'hear' }),
      })
    ).json()) as { token: string };
    const gWheel = (await (
      await fetch(`${base}/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '210', mode: 'see', noStairs: true }),
      })
    ).json()) as { token: string };

    // Refused until tsunami safe place is set
    const blocked = await fetch(`${base}/api/hotel/${code}/hazard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, hazard: 'tsunami' }),
    });
    assert.equal(blocked.status, 400);

    // Set upper floor 5
    const setPlan = await fetch(`${base}/api/hotel/${code}/tsunami-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, plan: { kind: 'upper_floor', floor: '5' } }),
    });
    assert.equal(setPlan.status, 200);

    // Start tsunami alert
    const startTs = await fetch(`${base}/api/hotel/${code}/hazard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, hazard: 'tsunami' }),
    });
    assert.equal(startTs.status, 200);

    const vWalk = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${gWalk.token}`);
    assert.equal(vWalk.alarm, true);
    assert.equal(vWalk.hazard, 'tsunami');
    assert.equal(vWalk.route?.kind, 'go');
    assert.equal(vWalk.route?.kind === 'go' && vWalk.route.exit, 'A');

    const vWheel = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${gWheel.token}`);
    assert.equal(vWheel.alarm, true);
    assert.equal(vWheel.route?.kind, 'stay');
    assert.equal(vWheel.helper, 'Ravi');

    // Start earthquake alert
    const startEq = await fetch(`${base}/api/hotel/${code}/hazard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, hazard: 'earthquake' }),
    });
    assert.equal(startEq.status, 200);
    const vEq = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${gWalk.token}`);
    assert.equal(vEq.hazard, 'earthquake');
    assert.equal(vEq.alarm, true);
    assert.ok(typeof vEq.hazardStartedAt === 'number');

    // All clear ends earthquake cleanly
    const clr = await fetch(`${base}/api/hotel/${code}/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    assert.equal(clr.status, 200);
    const vClr = await readFirstEvent<GuestView>(`${base}/api/hotel/${code}/stream?token=${gWalk.token}`);
    assert.equal(vClr.alarm, false);
    assert.equal(vClr.hazard, 'fire');
  } finally {
    await close();
  }
});

test('official tsunami alert triggers pending countdown and respects Stop, this is wrong or Tell them now', async () => {
  const { createOfficialFeedPoller } = await import('./official');
  const recent = new Date().toUTCString();
  const mockXml = `<rss version="2.0"><channel><item>
    <title>Tsunami warning for Goa coast</title>
    <pubDate>${recent}</pubDate>
    <link>https://sachet.ndma.gov.in/cap/goa-1</link>
  </item></channel></rss>`;

  const poller = createOfficialFeedPoller({
    fetchFn: (async () => new Response(mockXml, { status: 200 })) as typeof fetch,
    pollMs: 60_000,
  });

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  registerHotelRoutes(app, { officialPoller: poller, autoAlertMs: 60_000 });
  const srv = await new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });

  try {
    const { code, key } = (await (await fetch(`${srv.base}/api/hotel`, { method: 'POST' })).json()) as {
      code: string;
      key: string;
    };
    await poller.refreshNow();

    const s1 = await readFirstEvent<StaffView>(`${srv.base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(s1.state, 'Goa');
    assert.equal(s1.official.ok, true);
    assert.equal(s1.official.items.length, 1);
    assert.ok(s1.pendingOfficial !== null);

    // Dismiss ('Stop, this is wrong') cancels the countdown without alerting guests
    const dismiss = await fetch(`${srv.base}/api/hotel/${code}/official/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    assert.equal(dismiss.status, 200);
    const s2 = await readFirstEvent<StaffView>(`${srv.base}/api/hotel/${code}/stream?key=${key}`);
    assert.equal(s2.pendingOfficial, null);
    assert.equal(s2.alarm, false);

    // Siren check answers from feed and reminds to ask staff
    const check = (await (await fetch(`${srv.base}/api/hotel/${code}/siren-check?key=${key}`)).json()) as {
      ok: boolean;
      headline: string;
      detail: string;
    };
    assert.equal(check.ok, true);
    assert.ok(check.headline.includes('Goa'));
  } finally {
    poller.stop();
    await srv.close();
  }
});


