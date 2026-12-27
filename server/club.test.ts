import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { registerClubRoutes, type ClubDeskView, type ClubExitView, type ClubGuestView } from './club';

function startServer() {
  const app = express();
  app.use(express.json());
  registerClubRoutes(app);
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

async function readNextSse<T>(reader: ReadableStreamDefaultReader<Uint8Array>, decoder: TextDecoder, bufRef: { buf: string }): Promise<T> {
  while (true) {
    const sep = bufRef.buf.indexOf('\n\n');
    if (sep >= 0) {
      const frame = bufRef.buf.slice(0, sep);
      bufRef.buf = bufRef.buf.slice(sep + 2);
      const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
      const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
      if (eventLine) continue; // skip beat frames
      if (dataLine) return JSON.parse(dataLine.slice(6)) as T;
    }
    const { value, done } = await reader.read();
    if (done) throw new Error('Stream ended unexpectedly');
    bufRef.buf += decoder.decode(value, { stream: true });
  }
}

test('club server assigns non-overlapping time slots to open exits, blocks smoky/closed exits, and tracks device counts', async () => {
  const srv = await startServer();
  const aborters: AbortController[] = [];
  try {
    const create = await fetch(`${srv.url}/api/club`, { method: 'POST' });
    assert.equal(create.status, 201);
    const { kind, code, key, hall } = (await create.json()) as {
      kind: string;
      code: string;
      key: string;
      hall: { name: string; exits: { id: string; cell: number }[]; safePlaces: { cell: number }[] };
    };
    assert.equal(kind, 'club');
    assert.equal(hall.name, 'Demo club');

    // Connect two exit devices: main and garden
    const openStream = async (qs: string) => {
      const ac = new AbortController();
      aborters.push(ac);
      const r = await fetch(`${srv.url}/api/club/${code}/stream?${qs}`, { signal: ac.signal });
      assert.equal(r.status, 200);
      return { reader: r.body!.getReader(), decoder: new TextDecoder(), bufRef: { buf: '' } };
    };

    const desk = await openStream(`key=${key}`);
    const exitMain = await openStream('exit=main');
    const exitGarden = await openStream('exit=garden');

    // Drain initial standby frames
    const d0 = await readNextSse<ClubDeskView>(desk.reader, desk.decoder, desk.bufRef);
    const m0 = await readNextSse<ClubExitView>(exitMain.reader, exitMain.decoder, exitMain.bufRef);
    const g0 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    assert.equal(m0.status, 'standby');
    assert.equal(g0.status, 'standby');
    assert.equal(d0.kind, 'club');

    // Join a guest at Table 1
    const join = await fetch(`${srv.url}/api/club/${code}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cell: hall.safePlaces[0].cell, mode: 'hear', lang: 'en' }),
    });
    assert.equal(join.status, 201);
    const { token } = (await join.json()) as { token: string };
    const guest = await openStream(`token=${token}`);
    const gv0 = await readNextSse<ClubGuestView>(guest.reader, guest.decoder, guest.bufRef);
    assert.equal(gv0.alarm, false);

    // Mark smoke near stage (cell 16) -> alarm starts, main and garden get DISTINCT non-overlapping time slots
    const smokeRes = await fetch(`${srv.url}/api/club/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, cell: 16, on: true }),
    });
    assert.equal(smokeRes.status, 200);

    // Read latest frames until alarm === true
    let m1 = await readNextSse<ClubExitView>(exitMain.reader, exitMain.decoder, exitMain.bufRef);
    while (!m1.alarm) m1 = await readNextSse<ClubExitView>(exitMain.reader, exitMain.decoder, exitMain.bufRef);
    let g1 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    while (!g1.alarm) g1 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);

    assert.equal(m1.status, 'open');
    assert.equal(g1.status, 'open');
    assert.equal(m1.soundAllowed, true);
    assert.equal(g1.soundAllowed, true);
    assert.notEqual(m1.slotIndex, g1.slotIndex, 'Exits must never share the same speech time slot');
    assert.equal(m1.slotCount, 4);
    assert.equal(g1.slotCount, 4);

    // Close main exit -> main becomes blocked and SILENT (soundAllowed false), garden stays open and slotCount drops to 3
    const closeRes = await fetch(`${srv.url}/api/club/${code}/exit-state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, exitId: 'main', closed: true }),
    });
    assert.equal(closeRes.status, 200);

    let m2 = await readNextSse<ClubExitView>(exitMain.reader, exitMain.decoder, exitMain.bufRef);
    while (m2.status !== 'blocked') m2 = await readNextSse<ClubExitView>(exitMain.reader, exitMain.decoder, exitMain.bufRef);
    assert.equal(m2.slotIndex, -1);
    assert.equal(m2.soundAllowed, false, 'Closed exit must stay silent so sound never pulls people towards a blocked door');

    let g2 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    while (g2.slotCount !== 3) g2 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    assert.equal(g2.status, 'open');
    assert.equal(g2.soundAllowed, true);

    // Smoke on garden exit cell -> garden also becomes blocked and SILENT
    const gardenCell = hall.exits.find((e) => e.id === 'garden')!.cell;
    const smokeGarden = await fetch(`${srv.url}/api/club/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, cell: gardenCell, on: true }),
    });
    assert.equal(smokeGarden.status, 200);
    let g3 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    while (g3.status !== 'blocked') g3 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    assert.equal(g3.slotIndex, -1);
    assert.equal(g3.soundAllowed, false, 'Smoky exit must stay silent so sound never pulls people towards smoke');

    // Clear smoke on garden exit cell so subsequent assertions see garden clear
    await fetch(`${srv.url}/api/club/${code}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, cell: gardenCell, on: false }),
    });
    let g4 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    while (g4.status !== 'open') g4 = await readNextSse<ClubExitView>(exitGarden.reader, exitGarden.decoder, exitGarden.bufRef);
    assert.equal(g4.soundAllowed, true);

    // Guest should receive an active clear route avoiding main
    let gv1 = await readNextSse<ClubGuestView>(guest.reader, guest.decoder, guest.bufRef);
    while (!gv1.alarm || !gv1.closedExits.includes('main')) {
      gv1 = await readNextSse<ClubGuestView>(guest.reader, guest.decoder, guest.bufRef);
    }
    assert.equal(gv1.route?.kind, 'go');
    assert.notEqual(gv1.route?.exitId, 'main');

    // Desk tracks connected devices per exit
    let d1 = await readNextSse<ClubDeskView>(desk.reader, desk.decoder, desk.bufRef);
    while (d1.exitDevices.main !== 1 || d1.exitDevices.garden !== 1 || !d1.alarm) {
      d1 = await readNextSse<ClubDeskView>(desk.reader, desk.decoder, desk.bufRef);
    }
    assert.equal(d1.exitDevices.main, 1);
    assert.equal(d1.exitDevices.garden, 1);
    assert.equal(d1.guestCount, 1);
  } finally {
    for (const ac of aborters) ac.abort();
    await srv.close();
  }
});
