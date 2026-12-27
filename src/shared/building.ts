/** One hotel floor as a straight corridor: stairs A on the left, 1 to 10 corridor sections, stairs B on the right. */
export interface Layout {
  floor: string;
  top: string[];
  bottom: string[];
}

export const MAX_COLUMNS = 10;
export const MAX_ROOM_CHARS = 10;
export const MAX_FLOOR_CHARS = 20;

export const DEFAULT_LAYOUT: Layout = {
  floor: '2',
  top: ['201', '202', '203', '204', '205', '206'],
  bottom: ['207', '208', '209', '210', '211', '212'],
};

export const COLUMNS = 6;
export const ZONES = ['A', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'B'] as const;
export type CorridorZone = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10';
export type Zone = 'A' | 'B' | CorridorZone;
export const ROOMS = [...DEFAULT_LAYOUT.top, ...DEFAULT_LAYOUT.bottom];
export const ANSWER_MS = 60_000;

const cleanCell = (v: string) => v.replace(/\s+/g, ' ').trim();

export function layoutColumns(layout: Layout = DEFAULT_LAYOUT): number {
  return Math.max(layout.top.length, layout.bottom.length);
}

export function zones(layout: Layout = DEFAULT_LAYOUT): Zone[] {
  const cols = layoutColumns(layout);
  return ['A', ...Array.from({ length: cols }, (_, i) => `C${i + 1}` as CorridorZone), 'B'];
}

export function layoutRooms(layout: Layout = DEFAULT_LAYOUT): string[] {
  return [...layout.top, ...layout.bottom].filter(Boolean);
}

export const isZone = (z: unknown, layout: Layout = DEFAULT_LAYOUT): z is Zone =>
  typeof z === 'string' && zones(layout).includes(z as Zone);

export const isRoom = (r: unknown, layout: Layout = DEFAULT_LAYOUT): r is string =>
  typeof r === 'string' && r.length > 0 && (layout.top.includes(r) || layout.bottom.includes(r));

export const zoneName = (z: Zone) => (z === 'A' || z === 'B' ? `stairs ${z}` : `corridor ${z.slice(1)}`);

export const roomPlace = (room: string, layout: Layout = DEFAULT_LAYOUT) => {
  const topIdx = layout.top.indexOf(room);
  if (topIdx !== -1) return { column: topIdx + 1, top: true };
  const botIdx = layout.bottom.indexOf(room);
  if (botIdx !== -1) return { column: botIdx + 1, top: false };
  throw new Error('Unknown room');
};

export function parseRowText(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw.split(',').map(cleanCell);
}

export function trimRowPadding(row: string[]): string[] {
  const copy = [...row];
  while (copy.length > 0 && copy[copy.length - 1] === '') copy.pop();
  return copy;
}

export type LayoutValidation = { ok: true; layout: Layout } | { ok: false; error: string };

/** Validates and normalizes a floor layout (1 to 10 columns, unique non-empty room numbers up to 10 chars, >= 1 room). */
export function validateLayout(raw: unknown): LayoutValidation {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Floor layout is missing.' };
  }
  const obj = raw as { floor?: unknown; top?: unknown; bottom?: unknown };
  if (!Array.isArray(obj.top) || !Array.isArray(obj.bottom)) {
    return { ok: false, error: 'Rooms above and below the corridor must be lists.' };
  }
  const floor = typeof obj.floor === 'string' ? cleanCell(obj.floor).slice(0, MAX_FLOOR_CHARS) : '';
  const cleanRow = (arr: unknown[]): string[] | null => {
    const out: string[] = [];
    for (const item of arr) {
      if (typeof item !== 'string') return null;
      out.push(cleanCell(item));
    }
    return out;
  };
  const topRaw = cleanRow(obj.top);
  const bottomRaw = cleanRow(obj.bottom);
  if (!topRaw || !bottomRaw) {
    return { ok: false, error: 'Room numbers must be text.' };
  }
  const cols = Math.max(topRaw.length, bottomRaw.length);
  if (cols < 1 || cols > MAX_COLUMNS) {
    return { ok: false, error: `A floor must have between 1 and ${MAX_COLUMNS} columns.` };
  }
  const top = Array.from({ length: cols }, (_, i) => topRaw[i] ?? '');
  const bottom = Array.from({ length: cols }, (_, i) => bottomRaw[i] ?? '');
  const seen = new Set<string>();
  for (const cell of [...top, ...bottom]) {
    if (!cell) continue;
    if (cell.length > MAX_ROOM_CHARS) {
      return { ok: false, error: `Room "${cell}" is too long (max ${MAX_ROOM_CHARS} characters).` };
    }
    const key = cell.toLowerCase();
    if (seen.has(key)) {
      return { ok: false, error: `Duplicate room number: ${cell}.` };
    }
    seen.add(key);
  }
  if (seen.size === 0) {
    return { ok: false, error: 'Add at least one room.' };
  }
  return { ok: true, layout: { floor, top, bottom } };
}

export type GuestMode = 'see' | 'hear' | 'feel';
export type ExitId = 'A' | 'B';
export type HelpReason = 'fell_or_ill' | 'unsafe' | 'other';

export const HELP_REASONS: Record<HelpReason, string> = {
  fell_or_ill: 'I fell or feel ill',
  unsafe: 'I feel unsafe',
  other: 'Something else',
};

export interface HelpRequest {
  id: string;
  guestId: string;
  room: string;
  reason: HelpReason;
  createdAt: number;
  helper: string | null;
}

export interface RouteOptions {
  noStairs?: boolean;
  refuges?: readonly ExitId[];
}

export type Route =
  | {
      kind: 'go';
      exit: ExitId;
      path: Zone[];
      side: 'left' | 'right';
      doors: number;
      waitAtRefuge?: boolean;
      steps: string[];
    }
  | { kind: 'stay'; steps: string[] };

const STAY: Route = { kind: 'stay', steps: ['Stay in your room', 'Close the door', 'Put wet cloth along the gap', 'Go to the window and wait'] };

/**
 * Breadth-first search over sections with no smoke. No way through means stay, never a guess.
 * Guests who cannot use stairs are never sent down stairs: they only go to a marked safe waiting
 * place by stairs A or B if reachable without smoke, otherwise they stay in their room.
 */
export function findRoute(
  room: string,
  smoke: Iterable<Zone>,
  layout: Layout = DEFAULT_LAYOUT,
  opts?: RouteOptions,
): Route {
  if (!isRoom(room, layout)) throw new Error('Unknown room');
  const noStairs = Boolean(opts?.noStairs);
  const allowedExits = noStairs ? new Set<ExitId>(opts?.refuges ?? []) : new Set<ExitId>(['A', 'B']);
  if (allowedExits.size === 0) return STAY;

  const floorZones = zones(layout);
  const blocked = new Set(smoke);
  const { column, top } = roomPlace(room, layout);
  if (blocked.has(floorZones[column])) return STAY;
  const from = new Map<number, number | null>([[column, null]]);
  const queue = [column];
  while (queue.length) {
    const at = queue.shift() as number;
    const isEnd = at === 0 || at === floorZones.length - 1;
    if (isEnd) {
      const exit: ExitId = at === 0 ? 'A' : 'B';
      if (!allowedExits.has(exit)) continue;
      const indices: number[] = [];
      for (let n: number | null = at; n !== null; n = from.get(n) ?? null) indices.unshift(n);
      const path = indices.map((n) => floorZones[n]);
      const right = at > column;
      const row = top ? layout.top : layout.bottom;
      let doors = 0;
      for (let k = 1; k < indices.length - 1; k++) {
        if (row[indices[k] - 1]) doors += 1;
      }
      return {
        kind: 'go',
        exit,
        path,
        side: right === top ? 'left' : 'right',
        doors,
        ...(noStairs ? { waitAtRefuge: true } : {}),
        steps: [
          // Facing the corridor from the top row, the map's right is the guest's left hand.
          `Turn ${right === top ? 'left' : 'right'} from your door`,
          ...(doors > 0 ? [`Pass ${doors} ${doors === 1 ? 'door' : 'doors'}`] : []),
          noStairs
            ? `Wait at the safe place by stairs ${exit}. Staff are coming.`
            : `Stairs ${exit} straight ahead`,
        ],
      };
    }
    for (const next of [at - 1, at + 1]) {
      if (next < 0 || next >= floorZones.length || from.has(next) || blocked.has(floorZones[next])) continue;
      from.set(next, at);
      queue.push(next);
    }
  }
  return STAY;
}

/** Both exits for a room: first stairs A (with B blocked), then stairs B (with A blocked). */
export function exitsFor(room: string, layout: Layout = DEFAULT_LAYOUT, opts?: RouteOptions): [Route, Route] {
  return [findRoute(room, ['B'], layout, opts), findRoute(room, ['A'], layout, opts)];
}

export const MAX_DUTY = 12;
export const MAX_HELPER_NAME = 24;

/** Cleans comma-separated staff names on duty: max 12 names, 24 characters each. */
export function parseDutyNames(raw: unknown): string[] {
  const items = typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw : [];
  return items
    .map((v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_HELPER_NAME) : ''))
    .filter(Boolean)
    .slice(0, MAX_DUTY);
}

export type Lang = 'en' | 'hi';
/** Fixed sentences, so no translation service is needed during a fire. */
export function routeSteps(r: Route, lang: Lang): string[] {
  if (lang === 'en') return r.steps;
  if (r.kind === 'stay') return ['कमरे में ही रहें', 'दरवाज़ा बंद रखें', 'दरवाज़े के नीचे गीला कपड़ा रखें', 'खिड़की के पास जाकर इंतज़ार करें'];
  return [
    `दरवाज़े से निकलकर ${r.side === 'left' ? 'बाएँ' : 'दाएँ'} मुड़ें`,
    ...(r.doors > 0 ? [`${r.doors} ${r.doors === 1 ? 'दरवाज़ा' : 'दरवाज़े'} पार करें`] : []),
    r.waitAtRefuge
      ? `सीढ़ी ${r.exit} के पास सुरक्षित स्थान पर रुकें। स्टाफ़ आ रहा है`
      : `सामने सीढ़ी ${r.exit} है`,
  ];
}

export const spokenRoute = (r: Route, changed: boolean, lang: Lang = 'en'): string =>
  lang === 'hi' ? spokenHindi(r, changed) : `${changed ? 'Stop. The way has changed.' : r.kind === 'go' ? 'Fire. Leave now. Do not use the lift.' : 'Fire.'} ${
    r.kind === 'stay' ? 'There is no clear way out.' : ''
  } ${r.steps.map((s) => (s.endsWith('.') ? s : `${s}.`)).join(' ')}`.replace(/\s+/g, ' ');

const spokenHindi = (r: Route, changed: boolean): string =>
  [
    changed ? 'रुकिए। रास्ता बदल गया है।' : r.kind === 'go' ? 'आग लगी है। अभी बाहर निकलें। लिफ़्ट का इस्तेमाल न करें।' : 'आग लगी है।',
    r.kind === 'stay' ? 'बाहर जाने का कोई सुरक्षित रास्ता नहीं है।' : '',
    ...routeSteps(r, 'hi').map((s) => `${s}।`),
  ].filter(Boolean).join(' ');

export type GuestStatus = 'ready' | 'alerted' | 'safe' | 'no_answer';
export interface DrillReport {
  startedAt: number;
  endedAt: number;
  rows: { room: string; mode: GuestMode; noStairs: boolean; seconds: number | null; helper: string | null }[];
}
export interface OfficialAlertItemView {
  id: string;
  title: string;
  publishedAt: number;
  link: string;
}
export interface OfficialAlertView {
  state: string;
  ok: boolean;
  checkedAt: number | null;
  lastReadAt: number | null;
  items: OfficialAlertItemView[];
  statusText: string;
  sampleLabel?: string;
}
export interface PendingOfficialTsunami {
  itemId: string;
  title: string;
  fireAt: number;
}
export interface StaffView {
  layout: Layout;
  smoke: Zone[];
  hazard: 'fire' | 'tsunami' | 'earthquake';
  alarm: boolean;
  hazardStartedAt: number | null;
  tsunamiPlan: { kind: 'upper_floor'; floor: string } | { kind: 'high_ground'; place: string } | null;
  state: string;
  official: OfficialAlertView;
  pendingOfficial: PendingOfficialTsunami | null;
  duty: string[];
  refuges: ExitId[];
  helpRequests: HelpRequest[];
  guests: {
    room: string;
    mode: GuestMode;
    noStairs: boolean;
    status: GuestStatus;
    online: boolean;
    route: Route | null;
    reported: boolean;
    helper: string | null;
    id: string;
    practised: boolean;
  }[];
  log: { at: number; text: string }[];
  report: DrillReport | null;
}
export interface GuestView {
  layout: Layout;
  room: string;
  mode: GuestMode;
  noStairs: boolean;
  refuges: ExitId[];
  hazard: 'fire' | 'tsunami' | 'earthquake';
  hazardStartedAt: number | null;
  tsunamiPlan: { kind: 'upper_floor'; floor: string } | { kind: 'high_ground'; place: string } | null;
  state: string;
  alarm: boolean;
  safe: boolean;
  route: Route | null;
  deadline: number | null;
  helper: string | null;
  help: HelpRequest | null;
  clearedAt: number | null;
}
