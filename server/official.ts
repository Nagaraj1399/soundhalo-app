export const SACHET_FEED_URL = 'https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml';
export const SACHET_HOME_URL = 'https://sachet.ndma.gov.in/';
export const FEED_POLL_MS = 60_000;
export const FEED_TIMEOUT_MS = 10_000;
export const FEED_MAX_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
export const FEED_WINDOW_MS = 24 * 60 * 60 * 1000; // last 24 hours
export const OFFICIAL_AUTO_ALERT_MS = 60_000;

export const INDIAN_STATES = [
  'Goa',
  'Andhra Pradesh',
  'Andaman and Nicobar Islands',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;

export const DEFAULT_STATE = 'Goa';

export function normalizeIndianState(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  const hit = INDIAN_STATES.find((s) => s.toLowerCase() === cleaned);
  return hit ?? null;
}

export interface OfficialFeedItem {
  id: string;
  title: string;
  pubDate: string;
  publishedAt: number;
  link: string;
  isTsunami: boolean;
  isIgnored: boolean;
}

export interface OfficialFeedSnapshot {
  ok: boolean;
  checkedAt: number | null;
  lastReadAt: number | null;
  items: OfficialFeedItem[];
}

export interface OfficialStateSummary {
  state: string;
  ok: boolean;
  checkedAt: number | null;
  lastReadAt: number | null;
  items: { id: string; title: string; publishedAt: number; link: string }[];
  statusText: string;
  sampleLabel?: string;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

function stripCdata(raw: string): string {
  const m = raw.trim().match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i);
  return m ? m[1] : raw;
}

/** Strips any HTML/XML tags and entities to safe plain text, with no long dashes. */
export function cleanPlainText(raw: string): string {
  const unwrapped = stripCdata(raw);
  // Strip tags before and after decoding entities so encoded markup like &lt;script&gt; never survives
  const noScript = unwrapped.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const pass1 = noScript.replace(/<[^>]*>/g, ' ');
  const decoded = decodeEntities(pass1);
  const pass2 = decoded
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');
  return pass2
    .replace(/[—–]/g, ', ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

/** Ensures any link points strictly to sachet.ndma.gov.in over http(s); otherwise uses SACHET home. */
export function sanitizeSachetLink(raw: string): string {
  const cleaned = decodeEntities(stripCdata(raw)).trim();
  if (!cleaned) return SACHET_HOME_URL;
  try {
    const url = new URL(cleaned);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return SACHET_HOME_URL;
    const host = url.hostname.toLowerCase();
    if (host === 'sachet.ndma.gov.in' || host.endsWith('.sachet.ndma.gov.in')) {
      return url.toString();
    }
    return SACHET_HOME_URL;
  } catch {
    return SACHET_HOME_URL;
  }
}

/** Whole-word match for state names so 'Goa' never matches 'Goalpara' or 'Goalundo'. */
export function matchesStateWholeWord(text: string, state: string): boolean {
  const s = state.trim();
  if (!s || !text) return false;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(s)}(?![\\p{L}\\p{N}])`, 'iu');
  return re.test(text);
}

/** True if the alert text names tsunami in English or Hindi. */
export function containsTsunamiWord(text: string): boolean {
  if (!text) return false;
  if (/(?<![\p{L}\p{N}])tsunami(?![\p{L}\p{N}])/iu.test(text)) return true;
  // Hindi: सुनामी or त्सुनामी
  if (/सुनामी|त्सुनामी/u.test(text)) return true;
  return false;
}

/** True if the alert text marks a cancelled alert, test, exercise, or drill. */
export function isCancelledOrTestItem(text: string): boolean {
  if (!text) return false;
  if (/(?<![\p{L}\p{N}])(cancelled|canceled|test|testing|exercise|drill|mock)(?![\p{L}\p{N}])/iu.test(text)) {
    return true;
  }
  if (/रद्द|परीक्षण|अभ्यास|मॉक/u.test(text)) return true;
  return false;
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

/**
 * Small safe RSS/XML parser for NDMA SACHET feeds.
 * Never throws; returns parsed items from the last 24 hours only.
 */
export function parseSachetFeed(
  xml: string,
  nowMs: number = Date.now(),
): { ok: true; items: OfficialFeedItem[] } | { ok: false; items: [] } {
  try {
    if (typeof xml !== 'string' || xml.length === 0 || xml.length > FEED_MAX_BYTES) {
      return { ok: false, items: [] };
    }
    const hasRoot = /<rss\b/i.test(xml) || /<feed\b/i.test(xml) || /<channel\b/i.test(xml);
    if (!hasRoot) {
      return { ok: false, items: [] };
    }

    const items: OfficialFeedItem[] = [];
    const seen = new Set<string>();
    const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    let count = 0;

    while ((match = itemRe.exec(xml)) !== null && count < 400) {
      count++;
      const block = match[1];
      const title = cleanPlainText(extractTag(block, 'title'));
      const pubDateRaw = cleanPlainText(extractTag(block, 'pubDate'));
      const link = sanitizeSachetLink(extractTag(block, 'link'));
      if (!title || !pubDateRaw) continue;

      const parsed = Date.parse(pubDateRaw);
      if (!Number.isFinite(parsed)) continue;
      // Keep items from the last 24 hours (and reject dates more than 24 h in the future)
      const age = nowMs - parsed;
      if (age > FEED_WINDOW_MS || age < -FEED_WINDOW_MS) continue;

      const id = `${parsed}:${title.toLowerCase()}`;
      if (seen.has(id)) continue;
      seen.add(id);

      items.push({
        id,
        title,
        pubDate: pubDateRaw,
        publishedAt: parsed,
        link,
        isTsunami: containsTsunamiWord(title),
        isIgnored: isCancelledOrTestItem(title),
      });
    }

    // Reject severely malformed XML that opened <item> tags without closing any while containing no </channel>
    if (items.length === 0 && /<item\b/i.test(xml) && !/<\/item>/i.test(xml)) {
      return { ok: false, items: [] };
    }

    items.sort((a, b) => b.publishedAt - a.publishedAt);
    return { ok: true, items };
  } catch {
    return { ok: false, items: [] };
  }
}

export function formatClockHHMM(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Filters parsed items for a given state using whole-word matching. */
export function filterItemsForState(items: readonly OfficialFeedItem[], state: string): OfficialFeedItem[] {
  return items.filter((item) => matchesStateWholeWord(item.title, state));
}

/** Returns items that should trigger a tsunami auto-alert countdown for a hotel's state. */
export function findActionableTsunamiItems(
  items: readonly OfficialFeedItem[],
  state: string,
): OfficialFeedItem[] {
  return filterItemsForState(items, state).filter((item) => item.isTsunami && !item.isIgnored);
}

/** Formats the desk status summary without ever claiming safety when the feed failed. */
export function buildOfficialStateSummary(
  snapshot: OfficialFeedSnapshot,
  state: string,
): OfficialStateSummary {
  const matching = snapshot.ok ? filterItemsForState(snapshot.items, state) : [];
  let statusText: string;

  if (!snapshot.ok) {
    statusText = snapshot.lastReadAt
      ? `Could not reach the official feed. Last read ${formatClockHHMM(snapshot.lastReadAt)}.`
      : 'Could not reach the official feed.';
  } else if (matching.length === 0) {
    const checked = snapshot.checkedAt ? ` Checked ${formatClockHHMM(snapshot.checkedAt)}.` : '';
    statusText = `No official alert for ${state} now.${checked}`;
  } else {
    const checked = snapshot.checkedAt ? ` Checked ${formatClockHHMM(snapshot.checkedAt)}.` : '';
    statusText = `${matching.length} official ${matching.length === 1 ? 'alert' : 'alerts'} for ${state}.${checked}`;
  }

  return {
    state,
    ok: snapshot.ok,
    checkedAt: snapshot.checkedAt,
    lastReadAt: snapshot.lastReadAt,
    items: matching.slice(0, 12).map((i) => ({
      id: i.id,
      title: i.title,
      publishedAt: i.publishedAt,
      link: i.link,
    })),
    statusText,
  };
}

/**
 * Answers the 'Is this siren real?' button on the desk and guest covered screen.
 * Uses only the cached official feed and NEVER says there is no danger.
 */
export function answerSirenCheck(snapshot: OfficialFeedSnapshot, state: string): {
  headline: string;
  detail: string;
  items: { id: string; title: string; publishedAt: number; link: string }[];
  ok: boolean;
} {
  if (!snapshot.ok) {
    const last = snapshot.lastReadAt ? ` Last read ${formatClockHHMM(snapshot.lastReadAt)}.` : '';
    return {
      ok: false,
      headline: 'Could not reach the official alert feed.',
      detail: `Could not reach the official feed.${last} Ask hotel staff right away.`,
      items: [],
    };
  }

  const matching = filterItemsForState(snapshot.items, state);
  const checked = snapshot.checkedAt ? ` Checked ${formatClockHHMM(snapshot.checkedAt)}.` : '';

  if (matching.length > 0) {
    return {
      ok: true,
      headline: `Official feed lists ${matching.length} ${matching.length === 1 ? 'alert' : 'alerts'} for ${state}.`,
      detail: `${matching[0].title}.${checked} Follow instructions from hotel staff.`,
      items: matching.slice(0, 5).map((i) => ({
        id: i.id,
        title: i.title,
        publishedAt: i.publishedAt,
        link: i.link,
      })),
    };
  }

  return {
    ok: true,
    headline: `No official alert for ${state} on the feed right now.`,
    detail: `No official alert for ${state} now.${checked} This only shows what is on the NDMA feed. Ask hotel staff before assuming it is a test.`,
    items: [],
  };
}

/** Reads a Fetch Response body with a strict byte cap so oversized payloads cannot exhaust memory. */
async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > maxBytes) return null;
  if (!res.body) {
    const txt = await res.text();
    return Buffer.byteLength(txt, 'utf8') <= maxBytes ? txt : null;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  return merged.toString('utf8');
}

type FeedListener = (snapshot: OfficialFeedSnapshot) => void;

export interface OfficialFeedPoller {
  getSnapshot: () => OfficialFeedSnapshot;
  setActiveDeskCount: (count: number) => void;
  subscribe: (fn: FeedListener) => () => void;
  refreshNow: () => Promise<OfficialFeedSnapshot>;
  stop: () => void;
}

/**
 * Shared singleton-friendly poller: makes ONE request every 60 s for all open hotels,
 * and polls ONLY while at least one desk is open. Never throws.
 */
export function createOfficialFeedPoller(opts?: {
  fetchFn?: typeof fetch;
  pollMs?: number;
  timeoutMs?: number;
}): OfficialFeedPoller {
  const fetchFn = opts?.fetchFn ?? fetch;
  const pollMs = opts?.pollMs ?? FEED_POLL_MS;
  const timeoutMs = opts?.timeoutMs ?? FEED_TIMEOUT_MS;

  let snapshot: OfficialFeedSnapshot = {
    ok: false,
    checkedAt: null,
    lastReadAt: null,
    items: [],
  };

  let activeDesks = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight: Promise<OfficialFeedSnapshot> | null = null;
  const listeners = new Set<FeedListener>();

  const notify = () => {
    for (const fn of listeners) {
      try {
        fn(snapshot);
      } catch {
        // Never allow listener errors to disrupt polling
      }
    }
  };

  const refreshNow = async (): Promise<OfficialFeedSnapshot> => {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const now = Date.now();
      try {
        const res = await fetchFn(SACHET_FEED_URL, {
          method: 'GET',
          headers: { Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          snapshot = { ...snapshot, ok: false, checkedAt: now };
        } else {
          const text = await readBoundedText(res, FEED_MAX_BYTES);
          const parsed = text ? parseSachetFeed(text, now) : { ok: false as const, items: [] as OfficialFeedItem[] };
          if (parsed.ok) {
            snapshot = {
              ok: true,
              checkedAt: now,
              lastReadAt: now,
              items: parsed.items,
            };
          } else {
            snapshot = { ...snapshot, ok: false, checkedAt: now };
          }
        }
      } catch {
        snapshot = { ...snapshot, ok: false, checkedAt: now };
      } finally {
        inFlight = null;
      }
      notify();
      return snapshot;
    })();
    return inFlight;
  };

  const setActiveDeskCount = (count: number) => {
    const prev = activeDesks;
    activeDesks = Math.max(0, count);
    if (activeDesks > 0 && !timer) {
      if (prev === 0) void refreshNow();
      timer = setInterval(() => {
        if (activeDesks > 0) void refreshNow();
      }, pollMs);
      timer.unref?.();
    } else if (activeDesks === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const subscribe = (fn: FeedListener) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };

  const stop = () => {
    activeDesks = 0;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    listeners.clear();
  };

  return {
    getSnapshot: () => snapshot,
    setActiveDeskCount,
    subscribe,
    refreshNow,
    stop,
  };
}
