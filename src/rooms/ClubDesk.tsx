import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { DEFAULT_HALL, cellCoords } from '../shared/hall';
import type { ClubDeskView } from '../../server/club';
import { LazyClub } from '../twin/LazyClub';
import { HallMap2D } from '../twin/HallMap2D';
import { SoundHaloLogo } from '../lib/logo';
import { Button } from './ui';

const SESSION_KEY = 'soundhalo_club_desk_v1';

interface SavedSession {
  code: string;
  key: string;
}

export function ClubDesk() {
  const [session, setSession] = useState<SavedSession | null>(null);
  const [view, setView] = useState<ClubDeskView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tableQrs, setTableQrs] = useState<Record<string, string>>({});
  const [showTables, setShowTables] = useState(false);

  // Create or restore a live club session on the server
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as SavedSession;
          const check = await fetch(`/api/club/${encodeURIComponent(saved.code)}/info`);
          if (check.ok) {
            if (!cancelled) setSession(saved);
            return;
          }
        }
        const r = await fetch('/api/club', { method: 'POST' });
        if (!r.ok) throw new Error('Could not open club desk.');
        const data = (await r.json()) as { code: string; key: string };
        const next = { code: data.code, key: data.key };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
        if (!cancelled) setSession(next);
      } catch {
        if (!cancelled) setErr('Could not open the club fire desk. Reload to try again.');
      }
    };
    void init();
    return () => { cancelled = true; };
  }, []);

  // Connect live SSE stream
  useEffect(() => {
    if (!session) return;
    const es = new EventSource(
      `/api/club/${encodeURIComponent(session.code)}/stream?key=${encodeURIComponent(session.key)}`,
    );
    es.onmessage = (e) => {
      try {
        setView(JSON.parse(e.data) as ClubDeskView);
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, [session]);

  // Generate QR codes for table links when expanded
  useEffect(() => {
    if (!showTables || !session) return;
    let cancelled = false;
    const build = async () => {
      const hall = view?.hall ?? DEFAULT_HALL;
      const out: Record<string, string> = {};
      for (const t of hall.safePlaces) {
        const url = `${location.origin}/?club=${session.code}&at=${t.cell}`;
        out[t.id] = await QRCode.toDataURL(url, { width: 160, margin: 1 });
      }
      if (!cancelled) setTableQrs(out);
    };
    void build();
    return () => { cancelled = true; };
  }, [showTables, session, view?.hall]);

  const toggleSmoke = async (cell: number) => {
    if (!session || !view) return;
    const on = !view.smoke.includes(cell);
    await fetch(`/api/club/${encodeURIComponent(session.code)}/smoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: session.key, cell, on }),
    });
  };

  const toggleExit = async (exitId: string, closed: boolean) => {
    if (!session) return;
    await fetch(`/api/club/${encodeURIComponent(session.code)}/exit-state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: session.key, exitId, closed }),
    });
  };

  const allClear = async () => {
    if (!session) return;
    await fetch(`/api/club/${encodeURIComponent(session.code)}/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: session.key }),
    });
  };

  const hall = view?.hall ?? DEFAULT_HALL;
  const origin = typeof window !== 'undefined' ? location.origin : '';

  return (
    <div className="min-h-screen bg-[#111412] text-slate-100">
      <header className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 border-b border-line px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <SoundHaloLogo className="h-7 w-7" />
            <span className="font-display text-lg font-bold text-white">SoundHalo</span>
          </a>
          <span className="text-sm text-slate-400">Club desk · {hall.name}</span>
          {session && (
            <span className="rounded-md border border-line bg-[#19201c] px-2.5 py-0.5 font-mono text-xs text-slate-200">
              {session.code}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <a href="/?club-demo" className="text-sm font-medium text-slate-300 hover:text-white hover:underline">
            Watch crowd demo
          </a>
          {view?.alarm && (
            <Button onClick={() => void allClear()} className="min-h-10 px-5 text-sm">
              All clear
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-8 px-5 py-6 sm:px-8">
        {err && (
          <p role="alert" className="rounded-xl border border-red-700 bg-red-950/60 p-4 text-sm text-red-200">
            {err}
          </p>
        )}

        {/* Top overview: 3D Club + 2D interactive smoke grid */}
        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="font-display text-2xl font-bold text-white">
                {view?.alarm ? 'Alarm active. Open exits are calling.' : 'Tap any floor square to mark smoke'}
              </h1>
              <span className="text-xs text-slate-400">Drag to turn · scroll to zoom</span>
            </div>
            <div className="h-[320px] w-full sm:h-[400px]">
              <LazyClub
                hall={hall}
                smoke={view?.smoke ?? []}
                closedExits={view?.closedExits ?? []}
                onCellClick={(cell) => void toggleSmoke(cell)}
                className="h-full w-full border border-line"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-white">Hall smoke map</h2>
              <span className="text-xs text-slate-400">
                {view?.smoke.length ? `${view.smoke.length} smoky cell${view.smoke.length === 1 ? '' : 's'}` : 'All clear'}
              </span>
            </div>
            <HallMap2D
              hall={hall}
              smoke={view?.smoke ?? []}
              closedExits={view?.closedExits ?? []}
              onCellToggle={(cell) => void toggleSmoke(cell)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                tone="quiet"
                className="min-h-10 px-4 text-sm"
                onClick={() => void toggleSmoke(16)}
              >
                {view?.smoke.includes(16) ? 'Clear stage smoke' : 'Mark smoke near stage'}
              </Button>
              <Button
                tone="quiet"
                className="min-h-10 px-4 text-sm"
                onClick={() => void toggleSmoke(39)}
              >
                {view?.smoke.includes(39) ? 'Clear Main door smoke' : 'Mark smoke at Main door'}
              </Button>
            </div>
          </div>
        </section>

        {/* Exits & talking devices */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-white">Talking exits</h2>
            <p className="text-sm text-slate-400">
              Open each exit link on a plugged-in phone or tablet beside that door. Open exits take turns speaking so voices never clash.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {hall.exits.map((exit) => {
              const closed = view?.closedExits.includes(exit.id) ?? false;
              const smoky = view?.smoke.includes(exit.cell) ?? false;
              const devices = view?.exitDevices[exit.id] ?? 0;
              const exitUrl = session ? `${origin}/?exit=${session.code}&id=${exit.id}` : '';
              return (
                <div
                  key={exit.id}
                  className="flex flex-col justify-between space-y-4 rounded-xl border border-line bg-[#161c18] p-5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-white">{exit.name}</h3>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          closed || smoky ? 'bg-red-900/70 text-red-200' : 'bg-green-900/60 text-green-300'
                        }`}
                      >
                        {smoky ? 'Smoke' : closed ? 'Closed' : 'Open'}
                      </span>
                    </div>
                    <p className="text-sm text-slate-300">
                      Width {exit.width.toFixed(1)} m ·{' '}
                      <strong className="text-white">
                        {devices} {devices === 1 ? 'device' : 'devices'}
                      </strong>{' '}
                      connected
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Button
                      tone="quiet"
                      className="w-full min-h-10 text-sm"
                      onClick={() => void toggleExit(exit.id, !closed)}
                    >
                      {closed ? 'Re-open exit' : 'Close exit'}
                    </Button>
                    {session && (
                      <a
                        href={exitUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block rounded-full border border-slate-600 py-2 text-center text-sm font-semibold text-green-300 hover:border-green-400 hover:text-green-200"
                      >
                        Open exit device ↗
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Big screen / DJ screen + Guest tables */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line bg-[#161c18] p-6">
            <h2 className="font-display text-xl font-bold text-white">Halo on the club’s screens</h2>
            <p className="text-sm text-slate-300">
              Open a link on each screen. It plays the show, and in an alarm the music stops and Halo runs to the clear door on that side. A wall map screen is there too.
            </p>
            <p className="text-sm text-slate-400">
              Connected screens: <strong className="text-white">{view?.screenCount ?? 0}</strong> · Guests joined:{' '}
              <strong className="text-white">{view?.guestCount ?? 0}</strong> ({view?.safeCount ?? 0} safe)
            </p>
            {session && (
              <div className="flex flex-wrap gap-2 pt-1">
                {[['Stage screen', 'garden', 'main'], ['Bar screen', 'terrace', 'kitchen']].map(([name, l, r]) => (
                  <a key={name} href={`${origin}/?halo=${session.code}&left=${l}&right=${r}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-[#39ff88] px-5 text-sm font-semibold text-[#04230f] hover:brightness-90">
                    {name} ↗
                  </a>
                ))}
                <a
                  href={`${origin}/?screen=${session.code}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600"
                >
                  Wall map screen ↗
                </a>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-[#161c18] p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold text-white">Table QR cards</h2>
              <Button tone="quiet" className="min-h-10 px-4 text-sm" onClick={() => setShowTables((v) => !v)}>
                {showTables ? 'Hide table QRs' : 'Show table QRs'}
              </Button>
            </div>
            <p className="text-sm text-slate-300">
              Each table QR opens a guest guide tuned to that table facing the stage. Phones are never tracked.
            </p>
            {showTables && session && (
              <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
                {hall.safePlaces.map((t) => {
                  const pos = cellCoords(t.cell, hall.cols);
                  const url = `${origin}/?club=${session.code}&at=${t.cell}`;
                  return (
                    <a
                      key={t.id}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex flex-col items-center rounded-lg border border-line bg-[#101411] p-3 text-center hover:border-slate-400"
                    >
                      {tableQrs[t.id] && (
                        <img src={tableQrs[t.id]} alt={`QR code for ${t.name}`} className="h-24 w-24 rounded bg-white p-1" />
                      )}
                      <span className="mt-2 text-sm font-bold text-white">{t.name}</span>
                      <span className="text-xs text-slate-400">
                        Col {pos.col + 1}, Row {pos.row + 1}
                      </span>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Recent desk log */}
        {view && view.log.length > 0 && (
          <section className="rounded-xl border border-line bg-[#161c18] p-5">
            <h2 className="font-display text-base font-bold text-white">Club log</h2>
            <ul className="mt-2 space-y-1 text-sm text-slate-300">
              {view.log.slice(0, 8).map((entry, idx) => (
                <li key={`${entry.at}-${idx}`} className="flex gap-3">
                  <span className="font-mono text-xs text-slate-500">
                    {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
