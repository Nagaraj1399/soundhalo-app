import { useState } from 'react';
import { DEFAULT_HALL } from '../shared/hall';
import { SoundHaloLogo } from '../lib/logo';
import { LazyClub } from '../twin/LazyClub';
import { Burn } from './Burn';
import { ExitBox } from './ExitBox';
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

  if (q.has('burn')) return <Burn />;
  if (q.has('box')) return <ExitBox />;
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
    ['The basement kitchen had no emergency exit. Some people ran down to it.', 'The AI finds that trap before opening night, and a box at the stairs says: Not this way.'],
    ['There was no working fire alarm, and nobody announced that people should leave.', 'A box needs only smoke or an alarm sound to start. Then it speaks by itself, in English and Hindi.'],
    ['Exit signs were not lit, and there was no emergency lighting.', 'Each box has its own battery and light. It works when the power is gone.'],
    ['Exits were few and narrow.', 'The AI shows which door fails first and which repair helps most.'],
  ];
  const steps: [string, string, string, string][] = [
    ['Before opening', 'AI tries to trap people', 'It learns from every simulated fire and picks the next one to try. Then it lists what to repair.', '/?burn'],
    ['When the power dies', 'The boxes go on alone', 'No internet, no Wi-Fi, no mains. Clear doors call. Doors with smoke turn red and send people back.', '/?halo-demo'],
    ['Try one yourself', 'Turn an old phone into a box', 'Fix it beside a door and unplug the charger. Guests never hold a phone.', '/?box'],
  ];
  return (
    <div className="min-h-screen bg-[#0f1210] text-slate-100">
      <section className="relative h-[92vh] min-h-[560px] overflow-hidden">
        <LazyClub hall={DEFAULT_HALL} smoke={[]} autoplay haloScreens lightGuide blackout className="h-full w-full !rounded-none" />
        <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent p-4 sm:px-8 sm:py-6">
          <a href="/" className="pointer-events-auto flex items-center gap-2.5"><SoundHaloLogo className="h-7 w-7" /><span className="font-display text-lg font-bold">SoundHalo</span></a>
          <a href="/?night" className="pointer-events-auto grid min-h-11 place-items-center text-base font-medium hover:underline">Watch the film</a>
        </header>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/75 to-transparent px-5 pb-8 pt-28 sm:px-8 sm:pb-12">
          <h1 className="font-display max-w-4xl text-5xl font-bold leading-[1.02] sm:text-7xl">Burn the club before it opens.</h1>
          <p className="mt-4 max-w-2xl text-lg text-slate-200 sm:text-xl">Our AI tries to trap people in a simulated nightclub 1,000 times, so the owner can repair it first. And if the power dies in a real fire, the doors still speak.</p>
          <a href="/?burn" className="pointer-events-auto mt-6 inline-grid min-h-14 place-items-center rounded-xl bg-[#ff5a2b] px-8 text-lg font-semibold text-[#250700] hover:bg-[#ff7a52]">Watch the AI try</a>
        </div>
      </section>

      <main className="mx-auto max-w-[1160px] px-5 py-16 sm:px-8 sm:py-24">
        <ol className="divide-y divide-white/15 border-y border-white/15">
          {steps.map(([when, title, text, href]) => (
            <li key={href}>
              <a href={href} className="group grid gap-x-12 gap-y-2 py-8 md:grid-cols-[1fr_2fr]">
                <span className="text-lg text-slate-300">{when}</span>
                <span><b className="font-display block text-2xl font-bold group-hover:underline sm:text-4xl">{title}</b><span className="mt-2 block max-w-xl text-lg text-slate-300">{text}</span></span>
              </a>
            </li>
          ))}
        </ol>

        <h2 className="font-display mt-20 max-w-3xl text-3xl font-bold sm:text-5xl">Why people could not get out</h2>
        <p className="mt-4 max-w-2xl text-lg text-slate-300">In December 2025 a nightclub fire in Arpora, Goa killed 25 people. 20 of them were staff.</p>
        <dl className="mt-10 divide-y divide-white/15 border-y border-white/15">
          {facts.map(([what, does]) => (
            <div key={what} className="grid gap-2 py-6 md:grid-cols-2 md:gap-12">
              <dt className="text-lg text-slate-300 sm:text-xl">{what}</dt>
              <dd className="text-lg font-semibold text-white sm:text-xl">{does}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-sm text-slate-400">
          Left column as reported by{' '}
          <a className="underline hover:text-white" href="https://navhindtimes.in/nightclub-blaze-major-failure-in-life-safety-preparedness-report/" target="_blank" rel="noreferrer">The Navhind Times</a>{' '}and{' '}
          <a className="underline hover:text-white" href="https://gulfnews.com/world/asia/india/goa-nightclub-inferno-owner-breaks-silence-as-probe-finds-flammable-decor-single-exit-and-no-fire-clearance-1.500372627" target="_blank" rel="noreferrer">Gulf News</a>.
          We do not claim SoundHalo would have changed that night.
        </p>
      </main>
      <footer className="mx-auto max-w-[1160px] px-5 pb-10 text-sm text-slate-400 sm:px-8">
        <div className="border-t border-white/15 pt-8">
        A test build with an invented club, tried only in simulation and on phones. SoundHalo works beside certified alarms, exit signs, emergency lights and trained staff. It replaces none of them.
        </div>
      </footer>
    </div>
  );
}
