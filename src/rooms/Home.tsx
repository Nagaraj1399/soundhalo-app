import { useState } from 'react';
import { DEFAULT_LAYOUT } from '../shared/building';
import { DEFAULT_HALL } from '../shared/hall';
import { SoundHaloLogo } from '../lib/logo';
import { LazyTwin } from '../twin/LazyTwin';
import { LazyClub } from '../twin/LazyClub';
import { ClubDemo } from './ClubDemo';
import { ClubNight } from './ClubNight';
import { HaloScreen, HaloScreenDemo } from './HaloScreen';
import { HaloDemo } from './HaloDemo';
import { ClubDesk } from './ClubDesk';
import { ClubExit } from './ClubExit';
import { ClubGuest } from './ClubGuest';
import { ClubScreen } from './ClubScreen';
import { Demo } from './Demo';
import { HotelDesk } from './HotelDesk';
import { HotelGuest } from './HotelGuest';
import { SoloRoom } from './SoloRoom';
import { Story } from './Story';
import { Button } from './ui';

function StageStillPhotoToModel() {
  return (
    <svg
      viewBox="0 0 160 96"
      aria-hidden="true"
      className="h-20 w-36 shrink-0 rounded-lg border border-line bg-[#111412] sm:h-24 sm:w-40"
    >
      {/* Wall map card on left */}
      <rect x="10" y="20" width="42" height="56" rx="3" fill="#1c221e" stroke="#465048" strokeWidth="1.2" />
      <rect x="16" y="28" width="30" height="8" fill="#eae5d9" opacity="0.85" />
      <rect x="16" y="42" width="30" height="6" fill="#3a433d" />
      <rect x="16" y="54" width="30" height="8" fill="#eae5d9" opacity="0.85" />
      <line x1="58" y1="48" x2="72" y2="48" stroke="#616a63" strokeWidth="1.5" />
      <polyline points="68,44 73,48 68,52" fill="none" stroke="#616a63" strokeWidth="1.5" />
      {/* Isometric 3D hotel block on right */}
      <polygon points="82,58 118,36 150,52 114,74" fill="#232924" stroke="#465048" strokeWidth="1" />
      <polygon points="88,52 118,34 126,38 96,56" fill="#eae5d9" />
      <polygon points="104,60 134,42 142,46 112,64" fill="#d9d4c7" />
      <line x1="94" y1="59" x2="132" y2="38" stroke="#47802f" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function StageStillWalkBySound() {
  return (
    <svg
      viewBox="0 0 160 96"
      aria-hidden="true"
      className="h-20 w-36 shrink-0 rounded-lg border border-line bg-[#111412] sm:h-24 sm:w-40"
    >
      {/* Corridor outline */}
      <rect x="14" y="34" width="132" height="28" rx="3" fill="#232924" stroke="#3c453f" strokeWidth="1" />
      <rect x="14" y="34" width="18" height="28" rx="2" fill="#1c221e" stroke="#47802f" strokeWidth="1.2" />
      <text x="23" y="52" textAnchor="middle" fill="#86c06c" fontSize="11" fontWeight="700" fontFamily="system-ui">A</text>
      <rect x="128" y="34" width="18" height="28" rx="2" fill="#1c221e" stroke="#47802f" strokeWidth="1.2" />
      <text x="137" y="52" textAnchor="middle" fill="#86c06c" fontSize="11" fontWeight="700" fontFamily="system-ui">B</text>
      {/* Directional sound waves from A */}
      <path d="M 42 39 A 14 14 0 0 1 42 57" fill="none" stroke="#86c06c" strokeWidth="1.6" opacity="0.9" />
      <path d="M 52 33 A 22 22 0 0 1 52 63" fill="none" stroke="#86c06c" strokeWidth="1.4" opacity="0.55" />
      <path d="M 62 28 A 30 30 0 0 1 62 68" fill="none" stroke="#86c06c" strokeWidth="1.2" opacity="0.3" />
      {/* Guest dot and halo */}
      <circle cx="88" cy="48" r="11" fill="none" stroke="#86c06c" strokeWidth="1.4" opacity="0.7" />
      <circle cx="88" cy="48" r="4.5" fill="#f4f6f2" />
    </svg>
  );
}

function StageStillFireReroute() {
  return (
    <svg
      viewBox="0 0 160 96"
      aria-hidden="true"
      className="h-20 w-36 shrink-0 rounded-lg border border-line bg-[#111412] sm:h-24 sm:w-40"
    >
      <rect x="14" y="34" width="132" height="28" rx="3" fill="#232924" stroke="#3c453f" strokeWidth="1" />
      {/* Amber smoke glow at stairs A */}
      <circle cx="28" cy="48" r="18" fill="#d97706" opacity="0.28" />
      <circle cx="24" cy="46" r="10" fill="#8e9490" opacity="0.55" />
      <circle cx="34" cy="50" r="8" fill="#676d69" opacity="0.5" />
      {/* Safe stairs B */}
      <rect x="128" y="34" width="18" height="28" rx="2" fill="#1c221e" stroke="#47802f" strokeWidth="1.4" />
      <text x="137" y="52" textAnchor="middle" fill="#86c06c" fontSize="11" fontWeight="700" fontFamily="system-ui">B</text>
      {/* Green route turning from room 209 to stairs B */}
      <polyline points="72,62 72,48 124,48" fill="none" stroke="#52c443" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="118,43 125,48 118,53" fill="none" stroke="#86c06c" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="72" cy="64" r="4" fill="#f5b942" />
    </svg>
  );
}

export function Home() {
  const [solo, setSolo] = useState(false);
  const [heroPlace, setHeroPlace] = useState<'hotel' | 'club'>('club');
  const [openingWalk, setOpeningWalk] = useState(false);
  const [walkErr, setWalkErr] = useState<string | null>(null);

  const q = new URLSearchParams(location.search);
  const code = q.get('hotel');
  if (code && /^[A-Z0-9]{8}$/i.test(code)) {
    const auto = q.get('auto');
    return (
      <HotelGuest
        code={code}
        room={q.get('at')}
        auto={auto === 'see' || auto === 'hear' || auto === 'feel' ? auto : null}
        presetNoStairs={q.get('nostairs') === '1'}
        presetToken={q.get('token')}
        startWalk={q.get('walk') === '1'}
      />
    );
  }

  const exitCode = q.get('exit');
  const exitId = q.get('id');
  if (exitCode && /^[A-Z0-9]{8}$/i.test(exitCode) && exitId) {
    return <ClubExit code={exitCode} exitId={exitId} />;
  }

  const screenCode = q.get('screen');
  if (screenCode && /^[A-Z0-9]{8}$/i.test(screenCode)) {
    return <ClubScreen code={screenCode} />;
  }

  const clubCode = q.get('club');
  if (clubCode && /^[A-Z0-9]{8}$/i.test(clubCode)) {
    const rawAt = q.get('at');
    const parsedAt = rawAt !== null && /^\d+$/.test(rawAt) ? Number(rawAt) : null;
    return <ClubGuest code={clubCode} atCell={parsedAt} />;
  }

  const haloCode = q.get('halo');
  if (haloCode && /^[A-Z0-9]{8}$/i.test(haloCode)) {
    const side = (k: string, d: string) => DEFAULT_HALL.exits.find((e) => e.id === q.get(k))?.id ?? d;
    return <HaloScreen code={haloCode} leftExit={side('left', 'garden')} rightExit={side('right', 'main')} />;
  }

  if (q.has('halo-demo')) return <HaloDemo />;
  if (q.has('halo-screen')) return <HaloScreenDemo />;
  if (q.has('club-demo')) return <ClubDemo />;
  if (q.has('night')) return <ClubNight />;
  if (q.has('club-desk')) return <ClubDesk />;
  if (q.has('story')) return <Story />;
  if (q.has('demo')) return <Demo />;
  if (q.has('desk')) return <HotelDesk />;
  if (solo) return <SoloRoom onLeave={() => setSolo(false)} />;

  const openWalkDemo = async () => {
    setWalkErr(null);
    setOpeningWalk(true);
    try {
      const r = await fetch('/api/hotel', { method: 'POST' });
      if (!r.ok) throw new Error();
      const { code: newCode } = (await r.json()) as { code: string };
      location.assign(`/?hotel=${newCode}&at=209&auto=hear&walk=1`);
    } catch {
      setOpeningWalk(false);
      setWalkErr('Could not open the sound walk right now. Try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[#111412] text-slate-100">
      <header className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-5 pt-6 sm:px-8 lg:px-14">
        <a href="/" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <SoundHaloLogo className="h-7 w-7" />
          <span className="font-display text-lg font-bold text-slate-100">SoundHalo</span>
        </a>
        <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-slate-300 md:flex">
          <a href="/?night" className="whitespace-nowrap hover:text-white hover:underline">Meet Halo</a>
          <a href="/?halo-demo" className="whitespace-nowrap hover:text-white hover:underline">Start a fire</a>
          <a href="/?story" className="whitespace-nowrap hover:text-white hover:underline">Hotel story</a>
          <a href="/?demo" className="whitespace-nowrap hover:text-white hover:underline">Hotel drill</a>
          <a href="/?club-demo" className="whitespace-nowrap hover:text-white hover:underline">Club demo</a>
          <a href="/?desk" className="whitespace-nowrap hover:text-white hover:underline">Hotel desk</a>
          <a href="/?club-desk" className="whitespace-nowrap hover:text-white hover:underline">Club desk</a>
        </nav>
      </header>

      <main>
        {/* Live 3D Hotel or Club running by itself beside left-aligned text */}
        <section className="border-b border-line bg-[#111412]">
          <div className="mx-auto grid max-w-[1400px] lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)] lg:items-center">
            <div className="order-1 flex flex-col lg:order-2">
              <div className="flex justify-end gap-2 px-5 pt-4 sm:px-8 lg:pr-14" role="tablist" aria-label="Live 3D scene">
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroPlace === 'hotel'}
                  onClick={() => setHeroPlace('hotel')}
                  className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
                    heroPlace === 'hotel'
                      ? 'border-brand-400 bg-brand-500/20 text-white'
                      : 'border-line bg-[#161b18] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Hotel at night
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroPlace === 'club'}
                  onClick={() => setHeroPlace('club')}
                  className={`cursor-pointer rounded-full border px-4 py-1.5 text-sm font-semibold transition ${
                    heroPlace === 'club'
                      ? 'border-brand-400 bg-brand-500/20 text-white'
                      : 'border-line bg-[#161b18] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Club at night
                </button>
              </div>
              <div className="h-[240px] w-full sm:h-[320px] lg:h-[500px]">
                {heroPlace === 'hotel' ? (
                  <LazyTwin
                    layout={DEFAULT_LAYOUT}
                    smoke={[]}
                    route={null}
                    autoplay
                    storyCamera="high"
                    className="h-full w-full rounded-none"
                  />
                ) : (
                  <LazyClub
                    hall={DEFAULT_HALL}
                    smoke={[]}
                    autoplay
                    haloScreens
                    haloLead
                    className="h-full w-full rounded-none"
                  />
                )}
              </div>
            </div>

            <div className="order-2 px-5 pb-12 pt-5 sm:px-8 lg:order-1 lg:py-20 lg:pl-14 lg:pr-6">
              <h1 className="font-display text-4xl font-bold leading-[1.06] text-white sm:text-5xl lg:text-6xl [text-wrap:balance]">
                In a fire, follow Halo.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-slate-200 sm:text-lg lg:text-xl">
                Nobody reads a phone while running. So the club’s own screens show somebody to run after. Halo runs to a clear door, calls from that side for guests who cannot see him, and turns round when smoke moves.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button
                  className="min-h-14 px-7 text-lg"
                  onClick={() => location.assign('/?night')}
                >
                  Meet Halo
                </Button>
                <Button
                  tone="quiet"
                  className="min-h-14 border-slate-500 bg-[#181d1a] px-7 text-lg text-slate-100 hover:border-slate-300"
                  onClick={() => location.assign('/?halo-demo')}
                >
                  Start a fire, watch him turn
                </Button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                <button
                  type="button"
                  disabled={openingWalk}
                  onClick={() => void openWalkDemo()}
                  className="cursor-pointer text-base font-medium text-slate-300 underline hover:text-white disabled:opacity-50"
                >
                  {openingWalk ? 'Opening sound walk...' : 'Walk it by sound'}
                </button>
                <a
                  href="/?demo"
                  className="text-base font-medium text-slate-300 underline hover:text-white"
                >
                  Try the live hotel drill
                </a>
              </div>
              {walkErr && <p role="alert" className="mt-3 text-sm font-semibold text-red-300">{walkErr}</p>}
            </div>
          </div>
        </section>

        {/* Three short editorial rows with a small still of each stage */}
        <section aria-label="How it works" className="mx-auto max-w-[1160px] px-5 py-14 sm:px-8 lg:px-14">
          <ol className="divide-y divide-line">
            <li className="flex flex-col gap-5 py-7 sm:flex-row sm:items-center sm:gap-8">
              <StageStillPhotoToModel />
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-semibold text-white">
                  Before: one photo becomes a 3D hotel
                </h2>
                <p className="text-base text-slate-300">
                  Staff take one photo of the floor plan, check every room number, and press Use this floor.
                </p>
              </div>
            </li>
            <li className="flex flex-col gap-5 py-7 sm:flex-row sm:items-center sm:gap-8">
              <StageStillWalkBySound />
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-semibold text-white">
                  Tonight: walk both exits by sound
                </h2>
                <p className="text-base text-slate-300">
                  Guests step along their corridor with earphones, hearing each door pass and wide-band exit bursts from stairs A and B.
                </p>
              </div>
            </li>
            <li className="flex flex-col gap-5 py-7 sm:flex-row sm:items-center sm:gap-8">
              <StageStillFireReroute />
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-semibold text-white">
                  In a fire: the sound moves to the clear exits
                </h2>
                <p className="text-base text-slate-300">
                  A door with smoke stays silent. Clear doors take turns to call people out.
                </p>
              </div>
            </li>
          </ol>
        </section>

        {/* Built for Goa: three plain sourced facts */}
        <section aria-label="Built for Goa" className="mx-auto max-w-[1160px] border-t border-line px-5 py-12 sm:px-8 lg:px-14">
          <h2 className="font-display text-2xl font-semibold text-white">Built for Goa</h2>
          <ul className="mt-5 grid gap-6 md:grid-cols-3">
            <li className="space-y-1.5 text-base leading-relaxed text-slate-200">
              <p>In December 2025 a nightclub fire in Arpora, Goa killed 25 people.</p>
              <p className="text-sm text-slate-400">
                Source:{' '}
                <a
                  href="https://www.foxnews.com/world/overnight-fire-india-nightclub-leaves-25-dead.amp"
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-300 underline hover:text-white"
                >
                  Fox News, AP
                </a>
              </p>
            </li>
            <li className="space-y-1.5 text-base leading-relaxed text-slate-200">
              <p>Goa held national tsunami drills at Morjim and Palolem in November 2024.</p>
              <p className="text-sm text-slate-400">
                Source:{' '}
                <a
                  href="https://www.goa.gov.in/wp-content/uploads/2024/11/NATIONAL-TSUNAMI-MOCK-1.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-300 underline hover:text-white"
                >
                  Government of Goa
                </a>
              </p>
            </li>
            <li className="space-y-1.5 text-base leading-relaxed text-slate-200">
              <p>In September 2023 a false tsunami alert caused panic in Porvorim.</p>
              <p className="text-sm text-slate-400">
                Source:{' '}
                <a
                  href="https://www.business-standard.com/india-news/false-tsunami-alert-triggers-panic-at-porvorim-in-goa-probe-ordered-123090700445_1.html"
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-300 underline hover:text-white"
                >
                  Business Standard
                </a>
              </p>
            </li>
          </ul>
          <p className="mt-6 text-sm text-slate-400">
            The club version is new and has only been tested in simulation.
          </p>
        </section>

        {/* Three operator & solo entries, left-aligned with clean spacing */}
        <section aria-label="Other ways to use SoundHalo" className="mx-auto max-w-[1160px] border-t border-line px-5 py-14 sm:px-8 lg:px-14">
          <div className="grid gap-12 md:grid-cols-3">
            <div className="space-y-4">
              <h2 className="font-display text-2xl font-semibold text-white">I work at a hotel</h2>
              <p className="max-w-md text-base leading-relaxed text-slate-300">
                Open the fire desk, import your corridor floor plan, and place each room’s QR card in the room.
              </p>
              <Button
                tone="quiet"
                className="min-h-12 border-slate-500 bg-transparent text-slate-100 hover:border-slate-300"
                onClick={() => location.assign('/?desk')}
              >
                Open the fire desk
              </Button>
            </div>
            <div className="space-y-4">
              <h2 className="font-display text-2xl font-semibold text-white">I run a club</h2>
              <p className="max-w-md text-base leading-relaxed text-slate-300">
                Turn any old phone or tablet at each exit into a talking exit, show the DJ big-screen alert, and print table QR cards.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  tone="quiet"
                  className="min-h-12 border-slate-500 bg-transparent text-slate-100 hover:border-slate-300"
                  onClick={() => location.assign('/?club-desk')}
                >
                  Open the club desk
                </Button>
                <a
                  href="/?club-demo"
                  className="inline-flex min-h-12 items-center text-sm font-semibold text-slate-300 underline hover:text-white"
                >
                  See the club test
                </a>
              </div>
            </div>
            <div className="space-y-4">
              <h2 className="font-display text-2xl font-semibold text-white">My hotel does not have this</h2>
              <p className="max-w-md text-base leading-relaxed text-slate-300">
                Use one phone alone. It listens for a fire alarm and gives you the way out you saved. It can also show a knock at the door.
              </p>
              <Button
                tone="quiet"
                className="min-h-12 border-slate-500 bg-transparent text-slate-100 hover:border-slate-300"
                onClick={() => setSolo(true)}
              >
                Use this phone alone
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-[1160px] border-t border-line px-5 py-8 text-sm text-slate-400 sm:px-8 lg:px-14">
        SoundHalo adds to certified fire alarms and trained staff. It does not replace them.
      </footer>
    </div>
  );
}
