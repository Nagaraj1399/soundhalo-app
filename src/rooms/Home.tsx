import { useState } from 'react';
import { DEFAULT_HALL } from '../shared/hall';
import { SoundHaloLogo } from '../lib/logo';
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

export function Home() {
  const [solo, setSolo] = useState(false);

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
  if (solo || q.has('solo')) return <SoloRoom onLeave={() => setSolo(false)} />;

  const facts: [string, string][] = [
    ['Many ran down to a basement kitchen that had no proper way out.', 'One lamp stays red on every door that leads nowhere. No green light ever goes there.'],
    ['No announcement told people to leave.', 'The music stops by itself. A voice says: Fire. Follow the light.'],
    ['Exits were few and narrow, and exit signs were not lit.', 'Before opening, the app checks that lamps reach every door. In a fire the light shares people between the clear doors.'],
    ['Visitors usually know only the way they came in.', 'Every night, between two songs, the lights rest on all the ways out.'],
  ];
  return (
    <div className="min-h-screen bg-[#0f1210] text-slate-100">
      <section className="relative h-[92vh] min-h-[560px] overflow-hidden">
        <LazyClub hall={DEFAULT_HALL} smoke={[]} autoplay haloScreens haloLead lightGuide className="h-full w-full !rounded-none" />
        <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent p-4 sm:px-8 sm:py-6">
          <a href="/" className="pointer-events-auto flex items-center gap-2.5"><SoundHaloLogo className="h-7 w-7" /><span className="font-display text-lg font-bold">SoundHalo</span></a>
          <nav aria-label="Primary" className="pointer-events-auto flex gap-5 text-base font-medium">
            <a href="/?night" className="grid min-h-11 place-items-center hover:underline">Watch the film</a>
          </nav>
        </header>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/75 to-transparent px-5 pb-8 pt-28 sm:px-8 sm:pb-12">
          <h1 className="font-display max-w-4xl text-5xl font-bold leading-[1.02] sm:text-7xl">In a fire, follow the light.</h1>
          <p className="mt-4 max-w-2xl text-lg text-slate-200 sm:text-xl">Nobody looks at a phone while running. So the club’s own party lights paint the way out on the floor.</p>
          <a href="/?halo-demo" className="pointer-events-auto mt-6 inline-grid min-h-14 place-items-center rounded-xl bg-[#39ff88] px-8 text-lg font-semibold text-[#04230f] hover:bg-[#7bffb0]">Start a fire and see</a>
        </div>
      </section>

      <main className="mx-auto max-w-[1160px] px-5 py-16 sm:px-8 sm:py-24">
        <h2 className="font-display max-w-3xl text-3xl font-bold sm:text-5xl">Why people could not get out</h2>
        <p className="mt-4 max-w-2xl text-lg text-slate-300">In December 2025 a nightclub fire in Arpora, Goa killed 25 people, 20 of them staff. This is what reports describe, and what SoundHalo does about each point.</p>
        <dl className="mt-10 divide-y divide-white/15 border-y border-white/15">
          {facts.map(([what, does]) => (
            <div key={what} className="grid gap-2 py-6 md:grid-cols-2 md:gap-12">
              <dt className="text-lg text-slate-300 sm:text-xl">{what}</dt>
              <dd className="text-lg font-semibold text-white sm:text-xl">{does}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-sm text-slate-400">
          Reported by{' '}
          <a className="underline hover:text-white" href="https://navhindtimes.in/nightclub-blaze-major-failure-in-life-safety-preparedness-report/" target="_blank" rel="noreferrer">The Navhind Times on the fire service report</a>{' '}and{' '}
          <a className="underline hover:text-white" href="https://gulfnews.com/world/asia/india/goa-nightclub-inferno-owner-breaks-silence-as-probe-finds-flammable-decor-single-exit-and-no-fire-clearance-1.500372627" target="_blank" rel="noreferrer">Gulf News</a>.
          The fourth point is our own reading of how visitors behave. Software cannot add a missing door, and we do not claim it would have changed that night.
        </p>

        <h2 className="font-display mt-20 max-w-3xl text-3xl font-bold sm:text-5xl">Light for those who cannot hear. Sound for those who cannot see.</h2>
        <p className="mt-4 max-w-2xl text-lg text-slate-300">A clear door calls out from its own speaker. A door with smoke stays silent. Nobody has to hold, open or read anything.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href="/?halo-demo" className="grid min-h-14 place-items-center rounded-xl bg-[#39ff88] px-7 text-lg font-semibold text-[#04230f]">Try the 3D club</a>
          <a href="/?night" className="grid min-h-14 place-items-center rounded-xl border border-white/30 px-7 text-lg font-semibold hover:border-white">Watch the film</a>
        </div>
      </main>
      <footer className="mx-auto max-w-[1160px] px-5 pb-10 text-sm text-slate-400 sm:px-8">
        <div className="border-t border-white/15 pt-8">
        A test build with an invented club, tried only in simulation. SoundHalo works beside certified alarms, exit signs, emergency lights and trained staff. It replaces none of them.
        </div>
      </footer>
    </div>
  );
}
