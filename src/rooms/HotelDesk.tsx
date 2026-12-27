import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  DEFAULT_LAYOUT,
  HELP_REASONS,
  layoutRooms,
  parseRowText,
  trimRowPadding,
  validateLayout,
  zoneName,
  zones,
  type ExitId,
  type GuestMode,
  type Layout,
  type StaffView,
  type Zone,
} from '../shared/building';
import {
  INDIAN_STATES,
  type Hazard,
  type TsunamiPlan,
} from '../shared/hazard';
import { shrinkToJpegBase64 } from '../lib/image';
import { SoundHaloLogo } from '../lib/logo';
import { unlockSound, wakeTone } from '../lib/wake';
import { FloorMap2D } from '../twin/FloorMap2D';
import { LazyTwin } from '../twin/LazyTwin';
import { Button } from './ui';

const LOOK_MS = 4000;
const STATUS = { ready: 'Ready', alerted: 'Alerted, waiting', safe: 'Safe', no_answer: 'No answer. Send a person' } as const;
const ORDER = { no_answer: 0, alerted: 1, ready: 2, safe: 3 } as const;
const MODE_LABEL: Record<GuestMode, string> = { hear: 'Blind', see: 'Deaf', feel: 'Deafblind' };

interface SirenCheckResponse {
  ok: boolean;
  sampleLabel?: string;
  headline: string;
  detail: string;
  items: { id: string; title: string; publishedAt: number; link: string }[];
}

export interface Hotel { code: string; key: string }

export function HotelDesk({ opened = null, embedded = false }: { opened?: Hotel | null; embedded?: boolean }) {
  const [hotel, setHotel] = useState<Hotel | null>(opened);
  const [view, setView] = useState<StaffView>({
    layout: DEFAULT_LAYOUT,
    smoke: [],
    hazard: 'fire',
    alarm: false,
    hazardStartedAt: null,
    tsunamiPlan: null,
    state: 'Goa',
    official: {
      state: 'Goa',
      ok: false,
      checkedAt: null,
      lastReadAt: null,
      items: [],
      statusText: 'Checking official feed...',
    },
    pendingOfficial: null,
    duty: [],
    refuges: [],
    helpRequests: [],
    guests: [],
    log: [],
    report: null,
  });
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [helper, setHelper] = useState('');
  const [dutyDraft, setDutyDraft] = useState('');
  const [dutySaved, setDutySaved] = useState(false);
  const [card, setCard] = useState('203');
  const [qr, setQr] = useState('');
  const [zone, setZone] = useState<Zone>('A');
  const [camera, setCamera] = useState<string | null>(null);

  // Tsunami safe place form state
  const [tsunamiKind, setTsunamiKind] = useState<'upper_floor' | 'high_ground'>('upper_floor');
  const [tsunamiFloor, setTsunamiFloor] = useState('5');
  const [tsunamiPlace, setTsunamiPlace] = useState('');
  const [tsunamiSaved, setTsunamiSaved] = useState(false);

  // Official alert pending countdown & siren check state
  const [pendingSecLeft, setPendingSecLeft] = useState(0);
  const [sirenLoading, setSirenLoading] = useState(false);
  const [sirenAnswer, setSirenAnswer] = useState<SirenCheckResponse | null>(null);

  // Floor plan import & live 3D preview state
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [readingPlan, setReadingPlan] = useState(false);
  const [planFloor, setPlanFloor] = useState(DEFAULT_LAYOUT.floor);
  const [planTop, setPlanTop] = useState(DEFAULT_LAYOUT.top.join(', '));
  const [planBottom, setPlanBottom] = useState(DEFAULT_LAYOUT.bottom.join(', '));
  const [planPreviewOpen, setPlanPreviewOpen] = useState(false);
  const [planBuildSeed, setPlanBuildSeed] = useState(0);
  const [planStatus, setPlanStatus] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [applyingPlan, setApplyingPlan] = useState(false);

  // Drill coach state
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachPoints, setCoachPoints] = useState<string[] | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);

  const video = useRef<HTMLVideoElement>(null);
  const stopCamera = useRef<(() => void) | null>(null);
  const seenHelpIds = useRef<Set<string>>(new Set());
  const seenOfficialId = useRef<string | null>(null);

  const layout: Layout = view.layout ?? DEFAULT_LAYOUT;
  const allZones = zones(layout);
  const allRooms = layoutRooms(layout);
  const roomsKey = allRooms.join('\0');
  const zonesKey = allZones.join('\0');

  const open = async () => {
    unlockSound();
    try {
      const r = await fetch('/api/hotel', { method: 'POST' });
      if (!r.ok) throw new Error();
      setHotel((await r.json()) as { code: string; key: string });
    } catch {
      setError('The desk could not be opened.');
    }
  };
  useEffect(() => {
    if (!hotel) return;
    const es = new EventSource(`/api/hotel/${hotel.code}/stream?key=${hotel.key}`);
    es.onmessage = (e) => {
      setLive(true);
      const next = JSON.parse(e.data) as StaffView;
      for (const hr of next.helpRequests ?? []) {
        if (!seenHelpIds.current.has(hr.id)) {
          seenHelpIds.current.add(hr.id);
          wakeTone();
        }
      }
      if (next.pendingOfficial && next.pendingOfficial.itemId !== seenOfficialId.current) {
        seenOfficialId.current = next.pendingOfficial.itemId;
        wakeTone();
      } else if (!next.pendingOfficial) {
        seenOfficialId.current = null;
      }
      setView(next);
    };
    es.onerror = () => setLive(false);
    return () => es.close();
  }, [hotel]);
  useEffect(() => () => stopCamera.current?.(), []);

  // Live countdown for incoming official tsunami alert
  const pendingFireAt = view.pendingOfficial?.fireAt ?? null;
  useEffect(() => {
    if (!pendingFireAt) {
      setPendingSecLeft(0);
      return;
    }
    const tick = () => setPendingSecLeft(Math.max(0, Math.ceil((pendingFireAt - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 400);
    return () => window.clearInterval(id);
  }, [pendingFireAt]);

  // Keep selected room card and camera zone valid when floor layout changes.
  useEffect(() => {
    if (allRooms.length > 0 && !allRooms.includes(card)) {
      setCard(allRooms[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsKey]);
  useEffect(() => {
    if (!allZones.includes(zone)) {
      setZone('A');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zonesKey]);

  // Clear drill coach suggestions whenever a new drill report finishes.
  const reportEndedAt = view.report?.endedAt ?? null;
  useEffect(() => {
    setCoachPoints(null);
    setCoachError(null);
  }, [reportEndedAt]);

  const link = hotel && card ? `${location.origin}/?hotel=${hotel.code}&at=${encodeURIComponent(card)}` : '';
  useEffect(() => { if (link) void QRCode.toDataURL(link, { margin: 1, width: 320 }).then(setQr); }, [link]);

  const post = async <T extends object = { error?: string; seen?: string; danger?: boolean }>(path: string, body: object) => {
    const r = await fetch(`/api/hotel/${hotel?.code}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: hotel?.key, ...body }),
    });
    const b = (await r.json()) as T & { error?: string };
    if (!r.ok) throw new Error(b.error ?? 'That did not work.');
    return b;
  };
  const startHazardDrill = (hazard: Hazard) => {
    setError(null);
    post('hazard', { hazard }).catch((e: Error) => setError(e.message));
  };
  const saveTsunamiPlan = () => {
    setError(null);
    setTsunamiSaved(false);
    const plan: TsunamiPlan =
      tsunamiKind === 'upper_floor'
        ? { kind: 'upper_floor', floor: tsunamiFloor }
        : { kind: 'high_ground', place: tsunamiPlace };
    post('tsunami-plan', { plan })
      .then(() => setTsunamiSaved(true))
      .catch((e: Error) => setError(e.message));
  };
  const checkSiren = async () => {
    if (!hotel) return;
    setError(null);
    setSirenLoading(true);
    try {
      const r = await fetch(`/api/hotel/${hotel.code}/siren-check?key=${encodeURIComponent(hotel.key)}`);
      const b = (await r.json()) as SirenCheckResponse & { error?: string };
      if (!r.ok) throw new Error(b.error ?? 'Could not check the official feed.');
      setSirenAnswer(b);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check the official feed.');
    } finally {
      setSirenLoading(false);
    }
  };
  const mark = (z: Zone) => {
    setError(null);
    post('smoke', { zone: z, on: !view.smoke.includes(z) }).catch((e: Error) => setError(e.message));
  };
  const watch = async () => {
    if (cameraStarting || stopCamera.current) return;
    setError(null);
    setCameraStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 960 } });
      const v = video.current;
      if (!v) return stream.getTracks().forEach((t) => t.stop());
      v.srcObject = stream;
      await v.play();
      let on = true;
      const at = zone;
      stopCamera.current = () => { on = false; stream.getTracks().forEach((t) => t.stop()); v.srcObject = null; stopCamera.current = null; setCamera(null); };
      setCamera('Reading...');
      setCameraStarting(false);
      const c = document.createElement('canvas');
      while (on) {
        c.width = 640;
        c.height = Math.round((640 * v.videoHeight) / v.videoWidth);
        c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
        const b = await post('look', { zone: at, imageBase64: c.toDataURL('image/jpeg', 0.7).split(',')[1] });
        if (!on) break;
        setCamera(b.seen ?? 'Nothing clear');
        await new Promise((r) => setTimeout(r, LOOK_MS));
      }
    } catch (e) {
      stopCamera.current?.();
      setError(e instanceof Error ? e.message : 'The camera could not start.');
    } finally {
      setCameraStarting(false);
    }
  };

  const readPlan = async () => {
    if (readingPlan) return;
    setPlanError(null);
    setPlanStatus(null);
    if (!planFile) {
      setPlanError('Choose a floor plan picture first.');
      return;
    }
    setReadingPlan(true);
    try {
      const imageBase64 = await shrinkToJpegBase64(planFile, 1600);
      const b = await post<{ readable: boolean; floor: string; top: string[]; bottom: string[]; problem: string }>('plan', { imageBase64 });
      if (b.readable) {
        setPlanFloor(b.floor);
        setPlanTop(trimRowPadding(b.top).join(', '));
        setPlanBottom(trimRowPadding(b.bottom).join(', '));
        setPlanPreviewOpen(true);
        setPlanBuildSeed((n) => n + 1);
        setPlanStatus('Floor plan read. Check every room against the 3D model and real corridor before pressing Use this floor.');
      } else {
        setPlanError(b.problem || 'The floor plan could not be read clearly.');
      }
    } catch (e) {
      setPlanError(e instanceof Error ? e.message : 'The floor plan could not be read.');
    } finally {
      setReadingPlan(false);
    }
  };

  const applyPlan = async () => {
    setPlanError(null);
    setPlanStatus(null);
    setApplyingPlan(true);
    try {
      const next: Layout = {
        floor: planFloor,
        top: parseRowText(planTop),
        bottom: parseRowText(planBottom),
      };
      const b = await post<{ layout: Layout; removed?: string[] }>('layout', { layout: next });
      setPlanFloor(b.layout.floor);
      setPlanTop(trimRowPadding(b.layout.top).join(', '));
      setPlanBottom(trimRowPadding(b.layout.bottom).join(', '));
      setPlanStatus(
        b.removed && b.removed.length > 0
          ? `Floor applied. Removed phones in rooms no longer on this floor: ${b.removed.join(', ')}.`
          : 'Floor applied.',
      );
    } catch (e) {
      setPlanError(e instanceof Error ? e.message : 'Could not apply this floor.');
    } finally {
      setApplyingPlan(false);
    }
  };

  const askCoach = async () => {
    if (coachLoading) return;
    setCoachError(null);
    setCoachLoading(true);
    try {
      const b = await post<{ points: string[] }>('coach', {});
      setCoachPoints(b.points);
    } catch (e) {
      setCoachError(e instanceof Error ? e.message : 'Could not get suggestions.');
    } finally {
      setCoachLoading(false);
    }
  };

  if (!hotel) {
    return (
      <main className="app-ground flex min-h-screen flex-col items-start justify-center gap-6 px-8 text-slate-900 dark:text-slate-100 md:px-24">
        <h1 className="font-display text-5xl font-bold">Hotel fire desk</h1>
        <p className="max-w-xl text-lg">See smoke on the floor map, guide each guest, and find who still needs a person.</p>
        <Button className="min-h-16 text-xl" onClick={() => void open()}>Open the desk</Button>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }
  const alarm = view.alarm;
  const focusGuest = view.guests.find((g) => g.status !== 'safe' && g.route?.kind === 'go') ?? null;

  const statusText = !live
    ? 'Not connected'
    : !alarm
      ? 'All clear'
      : view.hazard === 'tsunami'
        ? 'Tsunami warning'
        : view.hazard === 'earthquake'
          ? 'Earthquake'
          : view.smoke.length > 0
            ? `Smoke at ${view.smoke.map(zoneName).join(', ')}`
            : 'Fire alert';

  const statusTone = !alarm
    ? 'border border-line'
    : view.hazard === 'tsunami'
      ? 'bg-[#0C4A6E] text-white'
      : view.hazard === 'earthquake'
        ? 'bg-[#92400E] text-white'
        : 'bg-[#8E1F19] text-white';

  // Live 3D preview layout derived directly from staff text fields
  const parsedDraft = validateLayout({
    floor: planFloor,
    top: parseRowText(planTop),
    bottom: parseRowText(planBottom),
  });

  const Wrapper = embedded ? 'div' : 'main';
  return (
    <Wrapper className={`${embedded ? '' : 'app-ground p-2 sm:p-6'} space-y-5 text-slate-900 dark:text-slate-100`}>
      <header className="flex flex-wrap items-center gap-3">
        {!embedded && <SoundHaloLogo className="h-7 w-7" />}
        {embedded ? (
          <h2 className="font-display text-2xl font-bold">Hotel safety desk{layout.floor ? `, floor ${layout.floor}` : ''}</h2>
        ) : (
          <h1 className="font-display text-2xl font-bold">Hotel safety desk{layout.floor ? `, floor ${layout.floor}` : ''}</h1>
        )}
        <p aria-live="assertive" className={`ml-auto rounded-full px-4 py-1.5 font-semibold ${statusTone}`}>{statusText}</p>
      </header>

      {/* Pending official NDMA tsunami alert banner with 60-second auto-tell countdown */}
      {view.pendingOfficial && (
        <section
          aria-live="assertive"
          aria-label="Incoming official tsunami alert"
          className="space-y-3 rounded-xl border-2 border-sky-300 bg-[#0C4A6E] p-4 text-white"
        >
          <p className="text-xs font-bold uppercase tracking-wider text-sky-200">Official tsunami alert for {view.state}</p>
          <h2 className="font-display text-2xl font-bold">{view.pendingOfficial.title}</h2>
          <p className="text-lg font-semibold">
            Guests will be told in {pendingSecLeft} {pendingSecLeft === 1 ? 'second' : 'seconds'}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setError(null);
                post('official/confirm', {}).catch((e: Error) => setError(e.message));
              }}
              className="min-h-12 cursor-pointer rounded-full bg-white px-5 text-base font-bold text-slate-950"
            >
              Tell them now
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                post('official/dismiss', {}).catch((e: Error) => setError(e.message));
              }}
              className="min-h-12 cursor-pointer rounded-full border-2 border-white px-5 text-base font-bold text-white"
            >
              Stop, this is wrong
            </button>
          </div>
        </section>
      )}

      {/* Active guest help requests always shown at the very top */}
      {view.helpRequests.length > 0 && (
        <section
          aria-live="assertive"
          aria-label="Guest help requests"
          className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-950/60 p-4 text-white"
        >
          <h2 className="font-display text-xl font-bold text-amber-200">Help needed now</h2>
          <ul className="divide-y divide-amber-400/30">
            {view.helpRequests.map((hr) => (
              <li key={hr.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="text-lg font-bold">
                    Room {hr.room}: {HELP_REASONS[hr.reason]}
                  </p>
                  <p className="text-sm text-amber-100">
                    {new Date(hr.createdAt).toLocaleTimeString([], { hour12: false })}
                    {hr.helper ? ` · ${hr.helper} is going` : ' · No staff assigned yet'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!hr.helper && helper.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        post('help/going', { id: hr.id, name: helper }).catch((e: Error) => setError(e.message));
                      }}
                      className="min-h-10 cursor-pointer rounded-full border border-white px-4 text-sm font-bold text-white"
                    >
                      Send {helper.trim()}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      post('help/done', { id: hr.id }).catch((e: Error) => setError(e.message));
                    }}
                    className="min-h-10 cursor-pointer rounded-full bg-white px-5 text-sm font-bold text-slate-950"
                  >
                    Done
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!embedded && (
        <LazyTwin
          layout={layout}
          smoke={view.smoke}
          route={focusGuest?.route ?? null}
          guests={view.guests}
          selectedRoom={focusGuest?.room ?? null}
          hazard={view.hazard}
          hazardActive={alarm}
          onZone={mark}
          className="h-60 border border-line sm:h-80"
        />
      )}
      <FloorMap2D
        layout={layout}
        smoke={view.smoke}
        route={focusGuest?.route ?? null}
        guests={view.guests}
        onZone={mark}
      />

      {/* Three dangers drill controls + All clear */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-card px-4 py-3">
        <span className="text-sm font-semibold">Start alert or drill:</span>
        <button
          type="button"
          onClick={() => startHazardDrill('fire')}
          className={`min-h-10 cursor-pointer rounded-lg border px-4 text-sm font-bold transition ${
            alarm && view.hazard === 'fire'
              ? 'border-red-400 bg-[#8E1F19] text-white'
              : 'border-line bg-transparent hover:border-red-400'
          }`}
        >
          Fire
        </button>
        <button
          type="button"
          onClick={() => startHazardDrill('tsunami')}
          className={`min-h-10 cursor-pointer rounded-lg border px-4 text-sm font-bold transition ${
            alarm && view.hazard === 'tsunami'
              ? 'border-sky-300 bg-[#0C4A6E] text-white'
              : 'border-line bg-transparent hover:border-sky-400'
          }`}
        >
          Tsunami
        </button>
        <button
          type="button"
          onClick={() => startHazardDrill('earthquake')}
          className={`min-h-10 cursor-pointer rounded-lg border px-4 text-sm font-bold transition ${
            alarm && view.hazard === 'earthquake'
              ? 'border-amber-300 bg-[#92400E] text-white'
              : 'border-line bg-transparent hover:border-amber-400'
          }`}
        >
          Earthquake
        </button>
        {alarm && (
          <Button
            tone="quiet"
            className="ml-auto min-h-10 px-4 text-sm"
            onClick={() => {
              setError(null);
              post('clear', {}).catch((e: Error) => setError(e.message));
            }}
          >
            All clear
          </Button>
        )}
      </div>

      <p className="text-sm text-slate-600 dark:text-slate-300">
        Press the stairs or a corridor section to mark smoke, or press again to clear it.
      </p>

      {/* Tsunami safe place setup (must be set before sending a tsunami alert) */}
      {!alarm && (
        <section aria-label="Tsunami safe place" className="space-y-3 rounded-xl border border-line bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">Tsunami safe place</h2>
            {view.tsunamiPlan ? (
              <span className="font-semibold text-sky-300">
                Saved:{' '}
                {view.tsunamiPlan.kind === 'upper_floor'
                  ? `Upper floor ${view.tsunamiPlan.floor}`
                  : `High ground (${view.tsunamiPlan.place})`}
              </span>
            ) : (
              <span className="font-semibold text-amber-300">Not set yet. Set one before sending a tsunami alert.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="radio"
                name="tsunami-kind"
                checked={tsunamiKind === 'upper_floor'}
                onChange={() => { setTsunamiKind('upper_floor'); setTsunamiSaved(false); }}
                className="h-4 w-4 accent-sky-400"
              />
              <span>Upper floor</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 font-semibold">
              <input
                type="radio"
                name="tsunami-kind"
                checked={tsunamiKind === 'high_ground'}
                onChange={() => { setTsunamiKind('high_ground'); setTsunamiSaved(false); }}
                className="h-4 w-4 accent-sky-400"
              />
              <span>High ground</span>
            </label>
          </div>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveTsunamiPlan();
            }}
          >
            {tsunamiKind === 'upper_floor' ? (
              <label className="block font-semibold">
                Floor number
                <input
                  value={tsunamiFloor}
                  maxLength={12}
                  onChange={(e) => { setTsunamiFloor(e.target.value); setTsunamiSaved(false); }}
                  placeholder="5"
                  className="mt-1 block w-28 rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
            ) : (
              <label className="block flex-1 font-semibold">
                High ground description
                <input
                  value={tsunamiPlace}
                  maxLength={80}
                  onChange={(e) => { setTsunamiPlace(e.target.value); setTsunamiSaved(false); }}
                  placeholder="Hilltop behind the hotel"
                  className="mt-1 block w-full min-w-[14rem] rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
            )}
            <Button type="submit" tone="quiet" className="min-h-11 px-4 text-sm">
              Save safe place
            </Button>
            {tsunamiSaved && <span role="status" className="font-semibold text-brand-300">Saved</span>}
          </form>
        </section>
      )}

      {/* Official NDMA SACHET alerts panel */}
      <section aria-label={`Official alerts for ${view.state}`} className="space-y-3 rounded-xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-lg font-bold">Official alerts for {view.state}</h2>
            {view.official.sampleLabel && (
              <span className="rounded bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-200">
                {view.official.sampleLabel}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <span>State</span>
              <select
                value={view.state}
                onChange={(e) => {
                  setError(null);
                  setSirenAnswer(null);
                  post('state', { state: e.target.value }).catch((err: Error) => setError(err.message));
                }}
                className="rounded-lg border border-slate-400 bg-card px-2.5 py-1.5 text-sm"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </label>
            <Button tone="quiet" className="min-h-10 px-4 text-sm" disabled={sirenLoading} onClick={() => void checkSiren()}>
              {sirenLoading ? 'Checking feed...' : 'Is this siren real?'}
            </Button>
          </div>
        </div>
        <p className={`text-sm font-medium ${view.official.ok ? 'text-slate-300' : 'text-amber-300'}`}>
          {view.official.statusText}
        </p>
        {view.official.items.length > 0 && (
          <ul className="divide-y divide-line text-sm">
            {view.official.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="font-semibold">{item.title}</span>
                <span className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="tabular-nums">
                    {new Date(item.publishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </span>
                  <a
                    href={item.link}
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-white"
                  >
                    sachet.ndma.gov.in
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
        {sirenAnswer && (
          <div aria-live="polite" className="space-y-1.5 rounded-lg border border-line bg-black/25 p-3 text-sm">
            {sirenAnswer.sampleLabel && (
              <p className="text-xs font-bold text-amber-200">{sirenAnswer.sampleLabel}</p>
            )}
            <p className="font-bold">{sirenAnswer.headline}</p>
            <p className="text-slate-300">{sirenAnswer.detail}</p>
            {sirenAnswer.items.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-slate-300">
                {sirenAnswer.items.map((it) => (
                  <li key={it.id}>
                    {it.title}{' '}
                    <a href={it.link} target="_blank" rel="noreferrer" className="underline">
                      sachet.ndma.gov.in
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Safe waiting places (refuges) for guests who cannot use stairs */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm">
        <span className="font-semibold">Safe waiting place (for guests who cannot use stairs):</span>
        {([
          { label: 'None', val: [] as ExitId[] },
          { label: 'Stairs A', val: ['A'] as ExitId[] },
          { label: 'Stairs B', val: ['B'] as ExitId[] },
          { label: 'Both', val: ['A', 'B'] as ExitId[] },
        ]).map((opt) => {
          const curKey = [...view.refuges].sort().join(',');
          const optKey = [...opt.val].sort().join(',');
          const active = curKey === optKey;
          return (
            <button
              key={opt.label}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setError(null);
                post('refuges', { refuges: opt.val }).catch((e: Error) => setError(e.message));
              }}
              className={`min-h-9 cursor-pointer rounded-lg border px-3 font-semibold transition ${
                active
                  ? 'border-brand-400 bg-brand-500/20 text-white'
                  : 'border-line bg-transparent text-slate-300 hover:border-slate-400'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {error && <p role="alert" className="font-semibold text-red-700 dark:text-red-300">{error}</p>}
      {view.report && !alarm && (
        <section className="rounded-xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-semibold">Drill report</h2>
          <p className="mt-1">Lasted {Math.round((view.report.endedAt - view.report.startedAt) / 1000)} seconds. {view.report.rows.filter((r) => r.seconds !== null).length} of {view.report.rows.length} guests said they were safe.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[20rem] text-left tabular-nums">
              <thead><tr><th className="py-1 pr-2">Room</th><th className="pr-2">Guest</th><th className="pr-2">Said safe after</th><th>Person sent</th></tr></thead>
              <tbody>{view.report.rows.map((r, i) => <tr key={i} className="border-t border-line"><td className="py-1.5 pr-2">{r.room}</td><td className="pr-2">{MODE_LABEL[r.mode]}{r.noStairs ? ', cannot use stairs' : ''}</td><td className="pr-2">{r.seconds === null ? 'Did not say' : `${r.seconds} s`}</td><td>{r.helper ?? 'None'}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="mt-4 space-y-3 border-t border-line pt-4">
            <Button tone="quiet" disabled={coachLoading} onClick={() => void askCoach()}>
              {coachLoading ? 'Thinking...' : 'What should we improve?'}
            </Button>
            {coachError && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{coachError}</p>}
            {coachPoints && (
              <div aria-live="polite" className="space-y-2">
                <ul className="list-disc space-y-1.5 pl-5">
                  {coachPoints.map((pt, i) => <li key={i}>{pt}</li>)}
                </ul>
                <p className="text-sm text-slate-600 dark:text-slate-300">AI suggestions. Your fire officer decides.</p>
              </div>
            )}
          </div>
        </section>
      )}
      <div className="grid gap-5 md:grid-cols-3">
        <section className="min-w-0 rounded-xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-semibold">Rescue list</h2>
          {!alarm ? (
            <form
              className="mt-3 space-y-2 border-b border-line pb-3"
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                setDutySaved(false);
                post('duty', { names: dutyDraft })
                  .then(() => setDutySaved(true))
                  .catch((err: Error) => setError(err.message));
              }}
            >
              <label className="block text-sm font-semibold">Helpers on duty (names separated by commas)
                <input
                  value={dutyDraft}
                  onChange={(e) => { setDutyDraft(e.target.value); setDutySaved(false); }}
                  placeholder="Ravi, Meera"
                  aria-describedby="duty-help"
                  className="mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
              <p id="duty-help" className="text-xs text-slate-600 dark:text-slate-300">When smoke starts, assigned first to guests who cannot use stairs, then blind or deafblind guests and anyone told to stay.</p>
              <div className="flex items-center gap-3">
                <Button type="submit" tone="quiet" className="min-h-11 px-5 text-sm">Save</Button>
                {dutySaved && <span role="status" className="text-sm font-semibold text-brand-700 dark:text-brand-300">Saved</span>}
              </div>
              {view.duty.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">On duty: {view.duty.join(', ')}</p>}
            </form>
          ) : (
            view.duty.length > 0 && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">On duty: {view.duty.join(', ')}</p>
          )}
          <label className="mt-3 block text-sm font-semibold">Staff member going
            <input value={helper} maxLength={24} onChange={(e) => setHelper(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base" />
          </label>
          {view.guests.length === 0 && <p className="mt-2">No guest phones yet.</p>}
          <ul className="divide-y divide-line">
            {[...view.guests].sort((a, b) => ORDER[a.status] - ORDER[b.status]).map((g) => (
              <li key={g.id} className="py-2.5">
                <b>Room {g.room}</b>, {MODE_LABEL[g.mode].toLowerCase()} guest
                {g.noStairs && <><br /><b className="text-amber-300">Cannot use stairs</b></>}
                <br />
                <span className={g.status === 'no_answer' ? 'font-bold text-red-700 dark:text-red-300' : ''}>{STATUS[g.status]}</span>
                {!g.online && ', phone offline'}
                {g.practised && <><br />Knows both exits</>}
                {g.reported && <><br />Says the way is blocked</>}
                {g.helper ? <><br /><b>{g.helper} is going</b></> : (g.status === 'no_answer' || g.reported || g.route?.kind === 'stay' || g.noStairs) && g.status !== 'safe' && (
                  <button
                    type="button"
                    aria-label={`${helper.trim() ? `Send ${helper.trim()}` : 'Send a person'} to room ${g.room}`}
                    className="mt-2 block min-h-11 cursor-pointer rounded-full bg-brand-500 px-5 font-semibold text-white"
                    onClick={() => { setError(null); post('going', { id: g.id, name: helper }).catch((e: Error) => setError(e.message)); }}
                  >
                    {helper.trim() ? `Send ${helper.trim()}` : 'Send a person'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section className="min-w-0 rounded-xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-semibold">Live log</h2>
          <ol className="mt-2 max-h-56 space-y-1.5 overflow-auto">
            {view.log.map((l, i) => <li key={i} className="text-sm"><span className="tabular-nums text-slate-600 dark:text-slate-300">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span> {l.text}</li>)}
          </ol>
        </section>
        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-semibold">Room card and camera</h2>
          <div className="flex flex-wrap gap-4">
            {qr && <img src={qr} alt={`QR code for room ${card}`} className="h-24 w-24 rounded-lg" />}
            <label className="font-semibold">Room card
              <select value={card} onChange={(e) => setCard(e.target.value)} className="mt-1 block rounded-lg border border-slate-400 bg-card px-3 py-2">{allRooms.map((r) => <option key={r}>{r}</option>)}</select>
              <a className="mt-1 block font-normal underline" href={link} target="_blank" rel="noreferrer">Open as guest</a>
            </label>
          </div>
          <label className="block font-semibold">Camera looks at
            <select value={zone} disabled={camera !== null} onChange={(e) => setZone(e.target.value as Zone)} className="mt-1 block w-full rounded-lg border border-slate-400 bg-card px-3 py-2 sm:ml-2 sm:mt-0 sm:inline sm:w-auto">{allZones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)}</select>
          </label>
          <video ref={video} muted playsInline className={camera ? 'w-full rounded-lg' : 'hidden'} />
          {camera && <p role="status">{camera}</p>}
          <Button tone="quiet" disabled={cameraStarting} onClick={() => (camera ? stopCamera.current?.() : void watch())}>
            {camera ? 'Stop camera' : cameraStarting ? 'Reading...' : 'Start camera'}
          </Button>
          <p className="text-sm text-slate-600 dark:text-slate-300">While the camera is on, one picture every few seconds goes to Google Gemini. Pictures are not stored here.</p>
        </section>
      </div>
      {!alarm && (
        <section aria-label="Your floor plan" className="space-y-4 rounded-xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-semibold">Your floor plan</h2>
          <div className="space-y-3">
            <label className="block text-sm font-semibold">Floor plan image
              <input
                type="file"
                accept="image/*"
                aria-describedby="plan-privacy"
                onChange={(e) => {
                  setPlanFile(e.target.files?.[0] ?? null);
                  setPlanError(null);
                  setPlanStatus(null);
                }}
                className="mt-1 block w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:border-line file:bg-card file:px-4 file:font-semibold"
              />
            </label>
            <p id="plan-privacy" className="text-sm text-slate-600 dark:text-slate-300">
              One straight corridor with stairs A on the left and stairs B on the right, up to 10 columns. The picture is shrunk in your browser and sent to Google Gemini. It is not stored.
            </p>
            <Button tone="quiet" disabled={readingPlan} onClick={() => void readPlan()}>
              {readingPlan ? 'Reading...' : 'Read my floor plan'}
            </Button>
          </div>
          <form
            className="space-y-4 border-t border-line pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void applyPlan();
            }}
          >
            {planPreviewOpen && (
              <div className="space-y-2">
                {parsedDraft.ok ? (
                  <LazyTwin
                    layout={parsedDraft.layout}
                    smoke={[]}
                    route={null}
                    guests={[]}
                    buildSeed={planBuildSeed}
                    className="h-52 border border-line sm:h-64"
                  />
                ) : (
                  <p role="status" className="rounded-lg border border-line px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                    3D preview paused: {parsedDraft.error}
                  </p>
                )}
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-3">
              <label className="block text-sm font-semibold">Floor name
                <input
                  value={planFloor}
                  maxLength={20}
                  onChange={(e) => { setPlanFloor(e.target.value); setPlanPreviewOpen(true); }}
                  placeholder="2"
                  className="mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">Rooms above the corridor (comma separated)
                <input
                  value={planTop}
                  onChange={(e) => { setPlanTop(e.target.value); setPlanPreviewOpen(true); }}
                  placeholder="201, 202, 203, 204, 205, 206"
                  className="mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
              <label className="block text-sm font-semibold">Rooms below the corridor (comma separated)
                <input
                  value={planBottom}
                  onChange={(e) => { setPlanBottom(e.target.value); setPlanPreviewOpen(true); }}
                  placeholder="207, 208, 209, 210, 211, 212"
                  className="mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3 py-2 text-base"
                />
              </label>
            </div>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Check every room against the real corridor before you use this.
            </p>
            {planStatus && <p role="status" className="text-sm font-semibold text-brand-700 dark:text-brand-300">{planStatus}</p>}
            {planError && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">{planError}</p>}
            <Button type="submit" disabled={applyingPlan}>
              {applyingPlan ? 'Applying...' : 'Use this floor'}
            </Button>
          </form>
        </section>
      )}
    </Wrapper>
  );
}
