import { useMemo, useRef, useState } from 'react';
import { DEFAULT_HALL } from '../shared/hall';
import { SoundHaloLogo } from '../lib/logo';
import { createSeededPopulation } from '../shared/crowd';
import { drawSeen, type Seen } from './cameraView';
import { LazyClub } from '../twin/LazyClub';
import { Burn } from './Burn';
import { ExitBox } from './ExitBox';
import { Eyes } from './Eyes';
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
  if (q.has('eyes')) return <Eyes />;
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

  return <Landing />;
}

function Landing() {
  const crowd = useMemo(() => createSeededPopulation(110, 202604), []);
  const ids = useMemo(() => crowd.map((a) => a.id), [crowd]);
  const eyes = useRef<HTMLCanvasElement>(null);
  const onTrack = useRef((pts: Seen) => { if (eyes.current) drawSeen(eyes.current, pts, crowd, 1, 0.85); });
  const facts: [string, string][] = [
    ['The basement kitchen had no emergency exit. Some people ran down to it.', 'The attacker finds that trap before opening night, and a box at the stairs says: Not this way.'],
    ['Exits were few and narrow.', 'The defender shows which new door helps most. During the night the cameras warn when a door is blocked.'],
    ['There was no working fire alarm, and nobody announced that people should leave.', 'The cameras see smoke and the music stops. Then every door speaks, in English and Hindi.'],
    ['Exit signs were not lit, and there was no emergency lighting.', 'Each box has its own battery and light. It works when the power and the cameras are gone.'],
  ];
  const steps: [string, string, string, string][] = [
    ['Before opening', 'Two AIs fight over the plan', 'One hunts for fires that trap people. The other repairs the club. Then the first attacks again.', '/?burn'],
    ['While people dance', 'The cameras count the crowd', 'The club already has cameras. The AI counts bodies, not faces. Try it on your own picture.', '/?eyes'],
    ['All night', 'What if a fire starts now?', 'With tonight’s crowd and tonight’s blocked doors, it burns the model again and warns the manager.', '/?halo-demo'],
    ['When the power dies', 'The AI stays on, in every door', 'No mains, no internet, no cameras. Each battery box still hears people in English, Hindi and Tamil, understands them, and speaks. Shout at one.', '/?box'],
  ];
  return (
    <div className="min-h-screen bg-[#0f1210] text-slate-100">
      <section className="relative h-[92vh] min-h-[560px] overflow-hidden">
        <LazyClub hall={DEFAULT_HALL} smoke={[]} agents={crowd} partyPhase shot={[2.2, 5.4, 10.2, 0.2, 0.2, -1.2]} track={ids} onTrack={onTrack.current} cameras haloScreens className="h-full w-full !rounded-none" />
        <canvas ref={eyes} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
        <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 to-transparent p-4 sm:px-8 sm:py-6">
          <a href="/" className="pointer-events-auto flex items-center gap-2.5"><SoundHaloLogo className="h-7 w-7" /><span className="font-display text-lg font-bold">SoundHalo</span></a>
          <a href="/?night" className="pointer-events-auto grid min-h-11 place-items-center text-base font-medium hover:underline">Watch the film</a>
        </header>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/75 to-transparent px-5 pb-8 pt-28 sm:px-8 sm:pb-12">
          <h1 className="font-display max-w-4xl text-5xl font-bold leading-[1.02] sm:text-7xl">Find the trap before the fire does.</h1>
          <p className="mt-4 max-w-2xl text-lg text-slate-200 sm:text-xl">AI that attacks a nightclub’s plan before opening, watches its exits all night through the cameras it already has, and stays awake in every door when the power and the network die.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href="/?halo-demo" className="pointer-events-auto grid min-h-14 place-items-center rounded-xl bg-[#39ff88] px-8 text-lg font-semibold text-[#04230f] hover:bg-[#7bffb0]">Spend a night in the club</a>
            <a href="/?burn" className="pointer-events-auto grid min-h-14 place-items-center rounded-xl bg-[#ff5a2b] px-8 text-lg font-semibold text-[#250700] hover:bg-[#ff7a52]">Watch the AIs fight</a>
          </div>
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
        A test build with an invented club, tried only in simulation. SoundHalo works beside certified alarms, exit signs, emergency lights and trained staff. It replaces none of them.
        </div>
      </footer>
    </div>
  );
}
