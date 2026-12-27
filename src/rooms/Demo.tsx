import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  findRoute,
  isRoom,
  zoneName,
  type StaffView,
  type Zone,
} from '../shared/building';
import { SoundHaloLogo } from '../lib/logo';
import { LazyTwin } from '../twin/LazyTwin';
import { HotelDesk, type Hotel } from './HotelDesk';
import { Button } from './ui';

/** Live drill stage: large 3D hotel, blind guest phone beside it, desk below, plus timed real server script. */
export function Demo() {
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [room203Token, setRoom203Token] = useState<string | null>(null);
  const [view, setView] = useState<StaffView>({ layout: DEFAULT_LAYOUT, smoke: [], duty: [], guests: [], log: [], report: null });
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [cameraMode, setCameraMode] = useState<'floor' | 'follow'>('floor');
  const [caption, setCaption] = useState('Press Play the drill to run the 24-second live drill, or click any corridor section by hand.');
  const timersRef = useRef<number[]>([]);
  const viewRef = useRef(view);
  viewRef.current = view;

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  const boot = async () => {
    setError(null);
    try {
      const r = await fetch('/api/hotel', { method: 'POST' });
      if (!r.ok) throw new Error();
      const h = (await r.json()) as Hotel;
      // Join deaf guest in room 203 so the 18 s server action ("I am safe") runs for a real guest.
      const j = await fetch(`/api/hotel/${h.code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: '203', mode: 'see' }),
      });
      if (j.ok) {
        const jb = (await j.json()) as { token?: string };
        setRoom203Token(jb.token ?? null);
      }
      setHotel(h);
    } catch {
      setError('The live drill could not start. Try again.');
    }
  };

  useEffect(() => {
    void boot();
    return () => clearTimers();
  }, []);

  useEffect(() => {
    if (!hotel) return;
    const es = new EventSource(`/api/hotel/${hotel.code}/stream?key=${hotel.key}`);
    es.onmessage = (e) => setView(JSON.parse(e.data) as StaffView);
    return () => es.close();
  }, [hotel]);

  const toggleSmoke = async (z: Zone, forceOn?: boolean) => {
    if (!hotel) return;
    setError(null);
    const on = forceOn !== undefined ? forceOn : !viewRef.current.smoke.includes(z);
    try {
      const r = await fetch(`/api/hotel/${hotel.code}/smoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key, zone: z, on }),
      });
      if (!r.ok) {
        const b = (await r.json()) as { error?: string };
        throw new Error(b.error ?? 'Could not update smoke.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update smoke.');
    }
  };

  const playDrill = async () => {
    if (!hotel) return;
    clearTimers();
    setError(null);
    setPlaying(true);

    // Ensure clean start if smoke was left on by hand
    if (viewRef.current.smoke.length > 0) {
      await fetch(`/api/hotel/${hotel.code}/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key }),
      });
    }

    // 0 s: smoke at stairs A
    setCaption('0 s: Smoke starts at stairs A. Room 209 turns toward stairs B.');
    await toggleSmoke('A', true);

    // 9 s: smoke at corridor section blocking room 209's new way
    timersRef.current.push(
      window.setTimeout(() => {
        const layout = viewRef.current.layout;
        let blockZone: Zone = 'C4';
        if (isRoom('209', layout)) {
          const r209 = findRoute('209', ['A'], layout);
          if (r209.kind === 'go' && r209.path.length >= 3) {
            blockZone = r209.path[1];
          }
        }
        setCaption(`9 s: Smoke spreads to ${zoneName(blockZone)}, blocking room 209’s new way. Room 209 is told to stay inside.`);
        void toggleSmoke(blockZone, true);
      }, 9000),
    );

    // 18 s: room 203 presses I am safe
    timersRef.current.push(
      window.setTimeout(() => {
        setCaption('18 s: Room 203 reaches safety and presses I am safe.');
        if (room203Token) {
          void fetch(`/api/hotel/${hotel.code}/safe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: room203Token }),
          });
        }
      }, 18_000),
    );

    // 24 s: drill ends and report shows
    timersRef.current.push(
      window.setTimeout(() => {
        setCaption('24 s: All clear. The drill ends and the drill report is ready below.');
        setPlaying(false);
        void fetch(`/api/hotel/${hotel.code}/clear`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: hotel.key }),
        });
      }, 24_000),
    );
  };

  const stopDrill = () => {
    clearTimers();
    setPlaying(false);
    setCaption('Timed drill paused. You can keep pressing any stairs or corridor section by hand.');
  };

  if (!hotel) {
    return (
      <main className="app-ground flex min-h-screen flex-col items-start justify-center gap-5 px-6 text-slate-100 sm:px-14">
        <a href="/" className="flex items-center gap-2.5">
          <SoundHaloLogo className="h-7 w-7" />
          <span className="font-display text-lg font-bold">SoundHalo</span>
        </a>
        <h1 className="font-display text-4xl font-bold">Live drill</h1>
        {error ? (
          <>
            <p role="alert" className="text-red-300">{error}</p>
            <Button onClick={() => void boot()}>Try again</Button>
          </>
        ) : (
          <p className="text-lg text-slate-300">Opening the live drill hotel...</p>
        )}
      </main>
    );
  }

  const blindGuest = view.guests.find((g) => g.room === '209') ?? view.guests.find((g) => g.mode === 'hear') ?? null;
  const stageRoom = blindGuest?.room ?? (isRoom('209', view.layout) ? '209' : null);
  const stageRoute =
    blindGuest?.route ??
    (stageRoom ? findRoute(stageRoom, view.smoke, view.layout) : null);

  return (
    <div className="min-h-screen bg-[#111412] text-slate-100">
      <header className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <a href="/" className="flex items-center gap-2 whitespace-nowrap">
            <SoundHaloLogo className="h-7 w-7" />
            <span className="font-display text-lg font-bold">SoundHalo</span>
          </a>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <h1 className="font-display text-lg font-semibold text-slate-200">Live drill</h1>
        </div>
        <div className="flex items-center gap-3">
          {playing ? (
            <Button tone="quiet" className="min-h-11 border-slate-500 bg-transparent px-5 text-sm text-slate-100" onClick={stopDrill}>
              Stop timer
            </Button>
          ) : (
            <Button className="min-h-11 px-6 text-sm" onClick={() => void playDrill()}>
              Play the drill
            </Button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] space-y-6 px-3 py-5 sm:px-6">
        <p role="status" aria-live="polite" className="text-base font-medium text-slate-200">
          {caption}
        </p>
        {error && <p role="alert" className="text-sm font-semibold text-red-300">{error}</p>}

        {/* Phone order: Stage first, then blind guest phone, then desk below. Desktop: Stage + Phone side-by-side, Desk below. */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <section aria-label="Live 3D hotel stage" className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="Camera view" className="inline-flex rounded-full border border-line bg-[#181d1a] p-1">
                <button
                  type="button"
                  aria-pressed={cameraMode === 'floor'}
                  onClick={() => setCameraMode('floor')}
                  className={`min-h-9 cursor-pointer rounded-full px-4 text-sm font-semibold ${
                    cameraMode === 'floor' ? 'bg-brand-500 text-white' : 'text-slate-200 hover:text-white'
                  }`}
                >
                  Whole floor
                </button>
                <button
                  type="button"
                  aria-pressed={cameraMode === 'follow'}
                  onClick={() => setCameraMode('follow')}
                  className={`min-h-9 cursor-pointer rounded-full px-4 text-sm font-semibold ${
                    cameraMode === 'follow' ? 'bg-brand-500 text-white' : 'text-slate-200 hover:text-white'
                  }`}
                >
                  Follow the guest
                </button>
              </div>
              <a href="/?story" className="text-sm font-medium text-slate-300 underline hover:text-white">
                Watch full escape story
              </a>
            </div>
            <LazyTwin
              layout={view.layout}
              smoke={view.smoke}
              route={stageRoute}
              guests={view.guests}
              selectedRoom={stageRoom}
              cameraMode={cameraMode}
              onZone={(z) => void toggleSmoke(z)}
              className="h-[300px] border border-line sm:h-[420px] lg:h-[520px]"
            />
            <p className="text-xs text-slate-400">
              Drag to turn, scroll or pinch to zoom. Press stairs or any corridor section to toggle smoke by hand, or use the desk controls below.
            </p>
          </section>

          <figure className="flex min-w-0 flex-col gap-2">
            <figcaption className="text-sm font-semibold text-slate-200">Blind guest, room 209</figcaption>
            <iframe
              title="Blind guest, room 209"
              allow="autoplay; screen-wake-lock; microphone"
              src={`/?hotel=${hotel.code}&at=209&auto=hear`}
              className="h-[540px] w-full rounded-xl border border-line bg-[#111412] lg:h-[520px]"
            />
          </figure>
        </div>

        <section aria-label="Hotel fire desk" className="border-t border-line pt-5">
          <HotelDesk opened={hotel} embedded />
        </section>
      </div>
    </div>
  );
}
