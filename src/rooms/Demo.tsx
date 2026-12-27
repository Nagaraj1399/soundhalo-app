import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  findRoute,
  isRoom,
  zoneName,
  type GuestMode,
  type StaffView,
  type Zone,
} from '../shared/building';
import type { Hazard } from '../shared/hazard';
import { SoundHaloLogo } from '../lib/logo';
import { LazyTwin } from '../twin/LazyTwin';
import { HotelDesk, type Hotel } from './HotelDesk';
import { Button } from './ui';

type DemoPersonaId = 'blind' | 'deaf' | 'deafblind' | 'nostairs';

interface DemoPersona {
  id: DemoPersonaId;
  label: string;
  caption: string;
  room: string;
  mode: GuestMode;
  noStairs: boolean;
}

const PERSONAS: DemoPersona[] = [
  { id: 'blind', label: 'Blind guest', caption: 'Blind guest, room 209', room: '209', mode: 'hear', noStairs: false },
  { id: 'deaf', label: 'Deaf guest', caption: 'Deaf guest, room 203', room: '203', mode: 'see', noStairs: false },
  { id: 'deafblind', label: 'Deafblind guest', caption: 'Deafblind guest, room 208 (buzz pattern bars)', room: '208', mode: 'feel', noStairs: false },
  { id: 'nostairs', label: 'Cannot use stairs', caption: 'Cannot use stairs, room 210', room: '210', mode: 'see', noStairs: true },
];

/** Live drill stage: large 3D hotel, guest phone switcher beside it, desk below, plus timed real server script. */
export function Demo() {
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [tokens, setTokens] = useState<Partial<Record<DemoPersonaId, string>>>({});
  const [activePersona, setActivePersona] = useState<DemoPersonaId>('blind');
  const [view, setView] = useState<StaffView>({
    layout: DEFAULT_LAYOUT,
    smoke: [],
    hazard: 'fire',
    alarm: false,
    hazardStartedAt: null,
    tsunamiPlan: { kind: 'upper_floor', floor: '5' },
    state: 'Goa',
    official: {
      state: 'Goa',
      ok: true,
      checkedAt: null,
      lastReadAt: null,
      items: [],
      statusText: 'DRILL. Not a real alert.',
      sampleLabel: 'DRILL. Not a real alert.',
    },
    pendingOfficial: null,
    duty: [],
    refuges: [],
    helpRequests: [],
    guests: [],
    log: [],
    report: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [selectedHazard, setSelectedHazard] = useState<Hazard>('fire');
  const [playing, setPlaying] = useState(false);
  const [cameraMode, setCameraMode] = useState<'floor' | 'follow'>('floor');
  const [caption, setCaption] = useState('Choose Fire, Tsunami, or Earthquake below, press Play the drill, or click any corridor section.');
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
      const r = await fetch('/api/hotel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ demo: true }),
      });
      if (!r.ok) throw new Error();
      const h = (await r.json()) as Hotel;

      // Seed helpers on duty so real staff assignment works immediately in the drill
      await fetch(`/api/hotel/${h.code}/duty`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: h.key, names: 'Ravi, Meera' }),
      });

      // Join all 4 real guests on the server (no duplicate joins when switching the phone!)
      const nextTokens: Partial<Record<DemoPersonaId, string>> = {};
      for (const p of PERSONAS) {
        const j = await fetch(`/api/hotel/${h.code}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room: p.room, mode: p.mode, noStairs: p.noStairs }),
        });
        if (j.ok) {
          const jb = (await j.json()) as { token?: string };
          if (jb.token) nextTokens[p.id] = jb.token;
        }
      }

      setTokens(nextTokens);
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
    es.onmessage = (e) => {
      const next = JSON.parse(e.data) as StaffView;
      setView(next);
      if (next.alarm) setSelectedHazard(next.hazard);
    };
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

  const triggerHazard = async (hazard: Hazard) => {
    if (!hotel) return;
    clearTimers();
    setPlaying(false);
    setSelectedHazard(hazard);
    setError(null);
    try {
      const r = await fetch(`/api/hotel/${hotel.code}/hazard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key, hazard }),
      });
      if (!r.ok) {
        const b = (await r.json()) as { error?: string };
        throw new Error(b.error ?? 'Could not start drill.');
      }
      if (hazard === 'tsunami') {
        setCaption('Tsunami drill active. Guests are sent up to floor 5 in blue while water rises below the floor edge. Room 210 stays at the door with Ravi.');
      } else if (hazard === 'earthquake') {
        setCaption('Earthquake drill active. Drop, cover your head, and hold on for 45 seconds, then leave by the stairs.');
      } else {
        setCaption('Fire drill active. Smoke marked at stairs A. Guests route to stairs B.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start drill.');
    }
  };

  const clearHazard = async () => {
    if (!hotel) return;
    clearTimers();
    setPlaying(false);
    setError(null);
    try {
      await fetch(`/api/hotel/${hotel.code}/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key }),
      });
      setCaption('All clear. Choose Fire, Tsunami, or Earthquake to start another drill.');
    } catch {
      setError('Could not clear the drill.');
    }
  };

  const playDrill = async () => {
    if (!hotel) return;
    clearTimers();
    setError(null);
    setPlaying(true);

    const hazard = viewRef.current.alarm ? viewRef.current.hazard : selectedHazard;

    if (viewRef.current.alarm || viewRef.current.smoke.length > 0) {
      await fetch(`/api/hotel/${hotel.code}/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key }),
      });
    }

    const markRoom203Safe = () => {
      const t203 = tokens.deaf;
      if (t203) {
        void fetch(`/api/hotel/${hotel.code}/safe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: t203 }),
        });
      }
    };

    const endDrill = () => {
      setCaption('24 s: All clear. The drill ends and the drill report is ready below.');
      setPlaying(false);
      void fetch(`/api/hotel/${hotel.code}/clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key }),
      });
    };

    if (hazard === 'tsunami') {
      setCaption('0 s: Tsunami warning. Guests go up to floor 5. Room 210 stays at the door with Ravi.');
      await fetch(`/api/hotel/${hotel.code}/hazard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key, hazard: 'tsunami' }),
      });

      timersRef.current.push(
        window.setTimeout(() => {
          setCaption('9 s: Smoke at stairs B. The way up changes to stairs A.');
          void toggleSmoke('B', true);
        }, 9000),
      );

      timersRef.current.push(
        window.setTimeout(() => {
          setCaption('18 s: Room 203 reaches floor 5 and presses I am safe.');
          markRoom203Safe();
        }, 18_000),
      );

      timersRef.current.push(window.setTimeout(endDrill, 24_000));
      return;
    }

    if (hazard === 'earthquake') {
      setCaption('0 s: Earthquake. Drop, cover your head, and hold on (shortened from 45 s to 9 s in this timed drill).');
      await fetch(`/api/hotel/${hotel.code}/hazard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: hotel.key, hazard: 'earthquake', holdMs: 9000 }),
      });

      timersRef.current.push(
        window.setTimeout(() => {
          setCaption('9 s: Shaking stops. Guests leave by the stairs, never the lift.');
        }, 9000),
      );

      timersRef.current.push(
        window.setTimeout(() => {
          setCaption('18 s: Room 203 reaches safety and presses I am safe.');
          markRoom203Safe();
        }, 18_000),
      );

      timersRef.current.push(window.setTimeout(endDrill, 24_000));
      return;
    }

    setCaption('0 s: Smoke starts at stairs A. Room 209 turns toward stairs B. Room 210 stays inside until a safe waiting place is marked.');
    await toggleSmoke('A', true);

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
        setCaption(`9 s: Smoke spreads to ${zoneName(blockZone)}, blocking room 209's new way. Room 209 is told to stay inside.`);
        void toggleSmoke(blockZone, true);
      }, 9000),
    );

    timersRef.current.push(
      window.setTimeout(() => {
        setCaption('18 s: Room 203 reaches safety and presses I am safe.');
        markRoom203Safe();
      }, 18_000),
    );

    timersRef.current.push(window.setTimeout(endDrill, 24_000));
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

  const persona = PERSONAS.find((p) => p.id === activePersona) ?? PERSONAS[0];
  const selectedGuest = view.guests.find((g) => g.room === persona.room) ?? null;
  const stageRoom = selectedGuest?.room ?? (isRoom(persona.room, view.layout) ? persona.room : null);
  const stageRoute =
    selectedGuest?.route ??
    (stageRoom
      ? findRoute(stageRoom, view.smoke, view.layout, {
          noStairs: persona.noStairs,
          refuges: view.refuges,
        })
      : null);

  const activeToken = tokens[persona.id];
  const phoneSrc = activeToken
    ? `/?hotel=${hotel.code}&token=${activeToken}`
    : `/?hotel=${hotel.code}&at=${persona.room}&auto=${persona.mode}${persona.noStairs ? '&nostairs=1' : ''}`;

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
        <div className="flex flex-wrap items-center gap-2">
          {(['fire', 'tsunami', 'earthquake'] as Hazard[]).map((hz) => {
            const active = view.alarm ? view.hazard === hz : selectedHazard === hz;
            return (
              <button
                key={hz}
                type="button"
                aria-pressed={active}
                onClick={() => void triggerHazard(hz)}
                className={`min-h-10 cursor-pointer rounded-full border px-4 text-sm font-semibold capitalize transition ${
                  active
                    ? hz === 'tsunami'
                      ? 'border-sky-400 bg-sky-700 text-white'
                      : hz === 'earthquake'
                        ? 'border-amber-400 bg-amber-700 text-white'
                        : 'border-red-400 bg-[#8E1F19] text-white'
                    : 'border-line bg-[#181d1a] text-slate-200 hover:border-slate-400'
                }`}
              >
                {hz}
              </button>
            );
          })}
          {view.alarm && (
            <Button tone="quiet" className="min-h-10 px-4 text-sm" onClick={() => void clearHazard()}>
              All clear
            </Button>
          )}
          {playing ? (
            <Button tone="quiet" className="min-h-10 border-slate-500 bg-transparent px-4 text-sm text-slate-100" onClick={stopDrill}>
              Stop timer
            </Button>
          ) : (
            <Button className="min-h-10 px-5 text-sm" onClick={() => void playDrill()}>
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

        {/* Phone order: Stage first, then guest phone with switcher, then desk below. */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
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
              hazard={view.hazard}
              hazardActive={view.alarm}
              onZone={(z) => void toggleSmoke(z)}
              className="h-[300px] border border-line sm:h-[420px] lg:h-[520px]"
            />
            <p className="text-xs text-slate-400">
              Drag to turn, scroll or pinch to zoom. Press Fire, Tsunami, or Earthquake above, or press stairs and corridor sections to toggle smoke.
            </p>
          </section>

          <figure className="flex min-w-0 flex-col gap-2">
            {/* Guest switcher above the phone */}
            <div role="tablist" aria-label="Switch guest phone" className="grid grid-cols-2 gap-1.5">
              {PERSONAS.map((p) => {
                const selected = p.id === activePersona;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActivePersona(p.id)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-2 text-xs font-semibold transition ${
                      selected
                        ? 'border-brand-400 bg-brand-500/20 text-white'
                        : 'border-line bg-[#161b18] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            <figcaption className="text-sm font-semibold text-slate-200">{persona.caption}</figcaption>
            <iframe
              key={phoneSrc}
              title={persona.caption}
              allow="autoplay; screen-wake-lock; microphone"
              src={phoneSrc}
              className="h-[560px] w-full rounded-xl border border-line bg-[#111412] lg:h-[540px]"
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
