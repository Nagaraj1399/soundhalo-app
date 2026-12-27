import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SACHET_HOME_URL,
  answerSirenCheck,
  buildOfficialStateSummary,
  findActionableTsunamiItems,
  matchesStateWholeWord,
  parseSachetFeed,
} from './official';

const NOW = Date.parse('2026-12-27T08:00:00Z');
const RECENT_DATE = 'Sun, 27 Dec 2026 07:30:00 GMT';
const OLD_DATE = 'Fri, 25 Dec 2026 07:30:00 GMT'; // > 24 h ago

test('parseSachetFeed parses recent items, strips HTML from titles, drops old items, and sanitizes links', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0">
    <channel>
      <title>NDMA SACHET</title>
      <item>
        <title><![CDATA[<b>Tsunami Warning</b> for Goa coast <script>alert(1)</script>]]></title>
        <pubDate>${RECENT_DATE}</pubDate>
        <link>https://sachet.ndma.gov.in/cap/123</link>
      </item>
      <item>
        <title>&lt;img src=x onerror=alert(2)&gt;Heavy rain in Goa</title>
        <pubDate>${RECENT_DATE}</pubDate>
        <link>javascript:alert(3)</link>
      </item>
      <item>
        <title>Old Tsunami Warning for Goa</title>
        <pubDate>${OLD_DATE}</pubDate>
        <link>https://sachet.ndma.gov.in/cap/old</link>
      </item>
    </channel>
  </rss>`;

  const res = parseSachetFeed(xml, NOW);
  assert.equal(res.ok, true);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].title.includes('<'), false);
  assert.equal(res.items[0].title.includes('script'), false);
  assert.equal(res.items[0].title, 'Tsunami Warning for Goa coast');
  assert.equal(res.items[0].link, 'https://sachet.ndma.gov.in/cap/123');
  assert.equal(res.items[1].title, 'Heavy rain in Goa');
  assert.equal(res.items[1].link, SACHET_HOME_URL);
});

test('whole-word state matching matches Goa but never Goalpara or Goalundo', () => {
  assert.equal(matchesStateWholeWord('Tsunami alert for Goa coast', 'Goa'), true);
  assert.equal(matchesStateWholeWord('North Goa, South Goa warning', 'Goa'), true);
  assert.equal(matchesStateWholeWord('Flood alert for Goalpara district, Assam', 'Goa'), false);
  assert.equal(matchesStateWholeWord('Heavy rain near Goalundo ferry', 'Goa'), false);
});

test('tsunami auto-alert triggers for real Goa tsunami (English and Hindi), ignores Goalpara, cancelled, test, exercise, drill', () => {
  const xml = `<rss version="2.0"><channel>
    <item>
      <title>Tsunami warning for Goalpara</title>
      <pubDate>${RECENT_DATE}</pubDate>
      <link>https://sachet.ndma.gov.in/cap/1</link>
    </item>
    <item>
      <title>Tsunami warning for Goa CANCELLED</title>
      <pubDate>${RECENT_DATE}</pubDate>
      <link>https://sachet.ndma.gov.in/cap/2</link>
    </item>
    <item>
      <title>National Tsunami Mock Drill in Goa</title>
      <pubDate>${RECENT_DATE}</pubDate>
      <link>https://sachet.ndma.gov.in/cap/3</link>
    </item>
    <item>
      <title>Tsunami exercise test for Goa</title>
      <pubDate>${RECENT_DATE}</pubDate>
      <link>https://sachet.ndma.gov.in/cap/4</link>
    </item>
    <item>
      <title>Goa coast सुनामी चेतावनी</title>
      <pubDate>${RECENT_DATE}</pubDate>
      <link>https://sachet.ndma.gov.in/cap/5</link>
    </item>
  </channel></rss>`;

  const parsed = parseSachetFeed(xml, NOW);
  assert.equal(parsed.ok, true);
  const actionable = findActionableTsunamiItems(parsed.items, 'Goa');
  assert.equal(actionable.length, 1);
  assert.equal(actionable[0].title, 'Goa coast सुनामी चेतावनी');
});

test('broken XML never throws and returns ok: false', () => {
  assert.equal(parseSachetFeed('', NOW).ok, false);
  assert.equal(parseSachetFeed('<html><body>502 Bad Gateway</body></html>', NOW).ok, false);
  assert.equal(parseSachetFeed('<rss><channel><item><title>Broken', NOW).ok, false);
});

test('status summary and siren check never say safe when feed failed', () => {
  const failed = buildOfficialStateSummary(
    { ok: false, checkedAt: NOW, lastReadAt: NOW - 120_000, items: [] },
    'Goa',
  );
  assert.equal(failed.ok, false);
  assert.ok(failed.statusText.startsWith('Could not reach the official feed. Last read '));
  assert.equal(/safe|no danger|all clear/i.test(failed.statusText), false);

  const sirenFailed = answerSirenCheck(
    { ok: false, checkedAt: NOW, lastReadAt: NOW - 120_000, items: [] },
    'Goa',
  );
  assert.equal(sirenFailed.ok, false);
  assert.equal(/no danger|safe/i.test(sirenFailed.headline + sirenFailed.detail), false);
  assert.ok(sirenFailed.detail.includes('Ask hotel staff'));

  const sirenEmpty = answerSirenCheck(
    { ok: true, checkedAt: NOW, lastReadAt: NOW, items: [] },
    'Goa',
  );
  assert.equal(sirenEmpty.ok, true);
  assert.ok(sirenEmpty.detail.includes('Ask hotel staff'));
  assert.equal(/there is no danger/i.test(sirenEmpty.headline), false);
});
