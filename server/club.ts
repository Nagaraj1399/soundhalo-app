import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Express, Response } from 'express';
import { getDb } from './db';
import {
  DEFAULT_HALL,
  assignExits,
  hallRoute,
  isValidCell,
  isWalkable,
  type ClubLang,
  type Hall,
  type HallRoute,
} from '../src/shared/hall';

export interface ClubDeskView {
  kind: 'club';
  code: string;
  hall: Hall;
  alarm: boolean;
  smoke: number[];
  closedExits: string[];
  openExitIds: string[];
  exitDevices: Record<string, number>;
  screenCount: number;
  guestCount: number;
  safeCount: number;
  log: { at: number; text: string }[];
}

export interface ClubExitView {
  kind: 'club';
  code: string;
  hallName: string;
  exitId: string;
  exitName: string;
  side: string;
  alarm: boolean;
  status: 'standby' | 'open' | 'blocked';
  /** True only when the exit is open and clear. Blocked or smoky exits must stay silent so sound never pulls people towards smoke. */
  soundAllowed: boolean;
  /** 0-based turn index among open exits so no two exits speak at once; -1 when not open */
  slotIndex: number;
  slotCount: number;
  slotMs: number;
  epochMs: number;
  serverNowMs: number;
}

export interface ClubScreenView {
  kind: 'club';
  code: string;
  hall: Hall;
  alarm: boolean;
  smoke: number[];
  closedExits: string[];
  openExitIds: string[];
}

export interface ClubGuestView {
  kind: 'club';
  code: string;
  hall: Hall;
  cell: number;
  alarm: boolean;
  notAtTable: boolean;
  safe: boolean;
  smoke: number[];
  closedExits: string[];
  openExitIds: string[];
  route: HallRoute | null;
}

interface ClubGuest {
  token: string;
  cell: number;
  mode: 'see' | 'hear';
  lang: ClubLang;
  notAtTable: boolean;
  safe: boolean;
  streams: Set<Response>;
}

interface Club {
  kind: 'club';
  code: string;
  key: string;
  createdAt: number;
  hall: Hall;
  smoke: Set<number>;
  closedExits: Set<string>;
  alarmEpochMs: number | null;
  deskStreams: Set<Response>;
  screenStreams: Set<Response>;
  exitDevices: Map<string, Set<Response>>;
  guests: Map<string, ClubGuest>;
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY = 86_400_000;
const MAX_CLUBS = 200;
const MAX_GUESTS = 240;
/** Time slot per speaking exit (3.6 s: wide-band locating burst + spoken English/Hindi 'Exit here'). */
export const EXIT_SLOT_MS = 3600;

const clubs = new Map<string, Club>();

const same = (a: unknown, b: string) =>
  typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function cloneDefaultHall(): Hall {
  return {
    name: DEFAULT_HALL.name,
    cols: DEFAULT_HALL.cols,
    rows: DEFAULT_HALL.rows,
    cells: [...DEFAULT_HALL.cells],
    exits: DEFAULT_HALL.exits.map((e) => ({ ...e })),
    safePlaces: DEFAULT_HALL.safePlaces.map((p) => ({ ...p })),
    blockedDoor: { ...DEFAULT_HALL.blockedDoor },
  };
}

function logClub(c: Club, text: string): void {
  getDb().prepare('INSERT INTO club_log (code, at, text) VALUES (?, ?, ?)').run(c.code, Date.now(), text);
}

function recentClubLog(code: string): { at: number; text: string }[] {
  const rows = getDb()
    .prepare('SELECT at, text FROM club_log WHERE code = ? ORDER BY id DESC LIMIT 30')
    .all(code) as { at: number; text: string }[];
  return rows.map((r) => ({ at: Number(r.at), text: String(r.text) }));
}

function openExitIdsFor(c: Club): string[] {
  return c.hall.exits
    .filter((e) => !c.closedExits.has(e.id) && !c.smoke.has(e.cell))
    .map((e) => e.id);
}

function deskView(c: Club): ClubDeskView {
  const exitDevices: Record<string, number> = {};
  for (const e of c.hall.exits) {
    exitDevices[e.id] = c.exitDevices.get(e.id)?.size ?? 0;
  }
  let safeCount = 0;
  for (const g of c.guests.values()) {
    if (g.safe) safeCount++;
  }
  return {
    kind: 'club',
    code: c.code,
    hall: c.hall,
    alarm: c.smoke.size > 0,
    smoke: [...c.smoke].sort((a, b) => a - b),
    closedExits: [...c.closedExits],
    openExitIds: openExitIdsFor(c),
    exitDevices,
    screenCount: c.screenStreams.size,
    guestCount: c.guests.size,
    safeCount,
    log: recentClubLog(c.code),
  };
}

function exitView(c: Club, exitId: string): ClubExitView {
  const exit = c.hall.exits.find((e) => e.id === exitId)!;
  const alarm = c.smoke.size > 0;
  const openIds = openExitIdsFor(c);
  const slotIndex = alarm ? openIds.indexOf(exitId) : -1;
  const status: ClubExitView['status'] = !alarm ? 'standby' : slotIndex >= 0 ? 'open' : 'blocked';
  return {
    kind: 'club',
    code: c.code,
    hallName: c.hall.name,
    exitId: exit.id,
    exitName: exit.name,
    side: exit.side,
    alarm,
    status,
    soundAllowed: status === 'open',
    slotIndex,
    slotCount: Math.max(1, openIds.length),
    slotMs: EXIT_SLOT_MS,
    epochMs: c.alarmEpochMs ?? Date.now(),
    serverNowMs: Date.now(),
  };
}

function screenView(c: Club): ClubScreenView {
  return {
    kind: 'club',
    code: c.code,
    hall: c.hall,
    alarm: c.smoke.size > 0,
    smoke: [...c.smoke].sort((a, b) => a - b),
    closedExits: [...c.closedExits],
    openExitIds: openExitIdsFor(c),
  };
}

function guestView(c: Club, g: ClubGuest, assignedRoutes: Record<number, HallRoute>): ClubGuestView {
  const alarm = c.smoke.size > 0;
  const route = alarm && !g.notAtTable ? (assignedRoutes[g.cell] ?? hallRoute(g.cell, c.smoke, c.closedExits, c.hall)) : null;
  return {
    kind: 'club',
    code: c.code,
    hall: c.hall,
    cell: g.cell,
    alarm,
    notAtTable: g.notAtTable,
    safe: g.safe,
    smoke: [...c.smoke].sort((a, b) => a - b),
    closedExits: [...c.closedExits],
    openExitIds: openExitIdsFor(c),
    route,
  };
}

const writeSse = (res: Response, payload: unknown) => {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
};

function pushClub(c: Club): void {
  const dv = deskView(c);
  for (const r of c.deskStreams) writeSse(r, dv);

  const sv = screenView(c);
  for (const r of c.screenStreams) writeSse(r, sv);

  for (const exit of c.hall.exits) {
    const devs = c.exitDevices.get(exit.id);
    if (!devs || devs.size === 0) continue;
    const ev = exitView(c, exit.id);
    for (const r of devs) writeSse(r, ev);
  }

  let assignedRoutes: Record<number, HallRoute> = {};
  if (c.smoke.size > 0 && c.guests.size > 0) {
    const counts = new Map<number, number>();
    for (const g of c.guests.values()) {
      if (!g.safe && !g.notAtTable) {
        counts.set(g.cell, (counts.get(g.cell) ?? 0) + 1);
      }
    }
    assignedRoutes = assignExits(counts, c.smoke, c.closedExits, c.hall).byCell;
  }

  for (const g of c.guests.values()) {
    if (g.streams.size === 0) continue;
    const gv = guestView(c, g, assignedRoutes);
    for (const r of g.streams) writeSse(r, gv);
  }
}

export function registerClubRoutes(app: Express): void {
  getDb().exec(
    'CREATE TABLE IF NOT EXISTS club_log (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL)',
  );

  const find = (code: string) => clubs.get(code.toUpperCase());

  app.post('/api/club', (_req, res) => {
    if (clubs.size >= MAX_CLUBS) {
      return void res.status(503).json({ error: 'Too many clubs are open. Try again later.' });
    }
    let code = '';
    do code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    while (clubs.has(code));

    const hall = cloneDefaultHall();
    const exitDevices = new Map<string, Set<Response>>();
    for (const e of hall.exits) exitDevices.set(e.id, new Set());

    const c: Club = {
      kind: 'club',
      code,
      key: randomBytes(24).toString('hex'),
      createdAt: Date.now(),
      hall,
      smoke: new Set(),
      closedExits: new Set(),
      alarmEpochMs: null,
      deskStreams: new Set(),
      screenStreams: new Set(),
      exitDevices,
      guests: new Map(),
    };
    clubs.set(code, c);
    logClub(c, 'Club desk opened');
    res.status(201).json({ kind: 'club', code, key: c.key, hall: c.hall });
  });

  app.get('/api/club/:code/info', (req, res) => {
    const c = find(req.params.code);
    if (!c) return void res.status(404).json({ error: 'This club code is not active.' });
    res.json({
      kind: 'club',
      code: c.code,
      hall: c.hall,
      alarm: c.smoke.size > 0,
      openExitIds: openExitIdsFor(c),
    });
  });

  app.post('/api/club/:code/join', (req, res) => {
    const c = find(req.params.code);
    if (!c) return void res.status(404).json({ error: 'This club code is not active.' });
    if (c.guests.size >= MAX_GUESTS) {
      return void res.status(429).json({ error: 'Too many phones have joined this club.' });
    }
    const rawCell = Number(req.body?.cell);
    const cell = isWalkable(rawCell, c.hall) ? rawCell : c.hall.safePlaces[0].cell;
    const g: ClubGuest = {
      token: randomBytes(16).toString('hex'),
      cell,
      mode: req.body?.mode === 'hear' ? 'hear' : 'see',
      lang: req.body?.lang === 'hi' ? 'hi' : 'en',
      notAtTable: req.body?.notAtTable === true,
      safe: false,
      streams: new Set(),
    };
    c.guests.set(g.token, g);
    pushClub(c);
    res.status(201).json({ token: g.token, cell: g.cell });
  });

  app.post('/api/club/:code/not-at-table', (req, res) => {
    const c = find(req.params.code);
    const g = c?.guests.get(String(req.body?.token ?? ''));
    if (!c || !g) return void res.status(404).json({ error: 'This phone is not joined.' });
    g.notAtTable = req.body?.notAtTable !== false;
    pushClub(c);
    res.json({ ok: true, notAtTable: g.notAtTable });
  });

  app.post('/api/club/:code/safe', (req, res) => {
    const c = find(req.params.code);
    const g = c?.guests.get(String(req.body?.token ?? ''));
    if (!c || !g) return void res.status(404).json({ error: 'This phone is not joined.' });
    if (c.smoke.size > 0 && !g.safe) {
      g.safe = true;
      pushClub(c);
    }
    res.json({ ok: true });
  });

  app.post('/api/club/:code/smoke', (req, res) => {
    const c = find(req.params.code);
    if (!c || !same(req.body?.key, c.key)) {
      return void res.status(403).json({ error: 'Only the club desk can do this.' });
    }
    const cell = Number(req.body?.cell);
    if (!isValidCell(cell, c.hall) || c.hall.cells[cell] === 'wall') {
      return void res.status(400).json({ error: 'Unknown hall cell.' });
    }
    const on = req.body?.on === true;
    const hadSmoke = c.smoke.size > 0;
    if (on) c.smoke.add(cell);
    else c.smoke.delete(cell);

    if (!hadSmoke && c.smoke.size > 0) {
      c.alarmEpochMs = Date.now();
      for (const g of c.guests.values()) g.safe = false;
      logClub(c, `Smoke marked at cell ${cell}. Alarm started`);
    } else if (hadSmoke && c.smoke.size === 0) {
      c.alarmEpochMs = null;
      logClub(c, 'All smoke cleared');
    } else {
      logClub(c, `${on ? 'Smoke marked' : 'Smoke cleared'} at cell ${cell}`);
    }
    pushClub(c);
    res.json({ ok: true, alarm: c.smoke.size > 0, smoke: [...c.smoke] });
  });

  app.post('/api/club/:code/exit-state', (req, res) => {
    const c = find(req.params.code);
    if (!c || !same(req.body?.key, c.key)) {
      return void res.status(403).json({ error: 'Only the club desk can do this.' });
    }
    const exitId = String(req.body?.exitId ?? '');
    const exit = c.hall.exits.find((e) => e.id === exitId);
    if (!exit) return void res.status(400).json({ error: 'Unknown exit.' });

    const closed = req.body?.closed === true;
    if (closed) c.closedExits.add(exitId);
    else c.closedExits.delete(exitId);
    logClub(c, `${exit.name}: ${closed ? 'closed by staff' : 'opened by staff'}`);
    pushClub(c);
    res.json({ ok: true, closedExits: [...c.closedExits] });
  });

  app.post('/api/club/:code/clear', (req, res) => {
    const c = find(req.params.code);
    if (!c || !same(req.body?.key, c.key)) {
      return void res.status(403).json({ error: 'Only the club desk can do this.' });
    }
    c.smoke.clear();
    c.alarmEpochMs = null;
    for (const g of c.guests.values()) g.safe = false;
    logClub(c, 'All clear given by club staff');
    pushClub(c);
    res.json({ ok: true });
  });

  app.get('/api/club/:code/stream', (req, res) => {
    const c = find(req.params.code);
    if (!c) return void res.status(404).end();

    const isDesk = same(req.query.key, c.key);
    const isScreen = req.query.screen === '1';
    const exitId = typeof req.query.exit === 'string' ? req.query.exit : '';
    const exitObj = exitId ? c.hall.exits.find((e) => e.id === exitId) : undefined;
    const guest = typeof req.query.token === 'string' ? c.guests.get(req.query.token) : undefined;

    if (!isDesk && !isScreen && !exitObj && !guest) {
      return void res.status(404).end();
    }

    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();

    let bucket: Set<Response>;
    if (isDesk) {
      bucket = c.deskStreams;
    } else if (isScreen) {
      bucket = c.screenStreams;
    } else if (exitObj) {
      bucket = c.exitDevices.get(exitObj.id)!;
    } else {
      bucket = guest!.streams;
    }

    bucket.add(res);
    pushClub(c);

    // 3-second heartbeat so exit phones reliably notice a 12-second outage during an alarm
    const beat = setInterval(() => {
      res.write(`event: beat\ndata: ${Date.now()}\n\n`);
    }, 3000);

    req.on('close', () => {
      clearInterval(beat);
      bucket.delete(res);
      pushClub(c);
    });
  });

  setInterval(() => {
    const now = Date.now();
    for (const c of clubs.values()) {
      if (now - c.createdAt > DAY) {
        for (const r of c.deskStreams) r.end();
        for (const r of c.screenStreams) r.end();
        for (const set of c.exitDevices.values()) for (const r of set) r.end();
        for (const g of c.guests.values()) for (const r of g.streams) r.end();
        clubs.delete(c.code);
      }
    }
  }, 60_000).unref();
}
