import { useEffect, useRef, useState } from 'react';
import { DEFAULT_HALL } from '../shared/hall';
import {
  createCrowdSimulation,
  exitDoorPoint,
  snapshotCrowd,
  stepCrowd,
  type CrowdSimulation,
  type CrowdSnapshot,
} from '../shared/crowd';
import { playExitChime, unlockSpatialAudio } from '../lib/soundway';
import { LazyClub } from '../twin/LazyClub';
import { SoundHaloLogo } from '../lib/logo';
import { Button } from './ui';

const DEMO_SEED = 202604;
const DEMO_COUNT = 80;

function useIsWideScreen(): boolean {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return wide;
}

function formatSeconds(sec: number): string {
  return `${sec.toFixed(1)} s`;
}

function Panel({
  title,
  subtitle,
  snap,
  cameraMode,
  accent,
}: {
  title: string;
  subtitle: string;
  snap: CrowdSnapshot;
  cameraMode: 'whole' | 'blind';
  accent: 'amber' | 'green';
}) {
  const smokeSet = new Set(snap.smoke);
  const done = snap.allOutAt !== null;

  return (
    <section className="flex flex-col space-y-3 rounded-2xl border border-line bg-[#151a17] p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-white">{title}</h2>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-sm font-semibold">
          <span className="font-mono text-slate-200">{formatSeconds(snap.time)}</span>
          <span
            className={`rounded-md px-2.5 py-0.5 text-xs font-bold ${
              done
                ? accent === 'green'
                  ? 'bg-green-900/70 text-green-200'
                  : 'bg-amber-900/70 text-amber-200'
                : 'bg-[#1f2722] text-slate-200'
            }`}
          >
            {done ? `All out in ${snap.allOutAt!.toFixed(1)} s` : `${snap.outCount} / ${snap.total} out`}
          </span>
        </div>
      </div>

      <div className="h-[270px] w-full sm:h-[340px] lg:h-[380px]">
        <LazyClub
          hall={DEFAULT_HALL}
          smoke={snap.smoke}
          closedExits={snap.closedExits}
          agents={snap.agents}
          cameraMode={cameraMode}
          className="h-full w-full border border-line"
        />
      </div>

      {/* Queue count per door */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DEFAULT_HALL.exits.map((exit) => {
          const smoky = smokeSet.has(exit.cell);
          const q = snap.queues[exit.id] ?? 0;
          const outVia = snap.exitedByDoor[exit.id] ?? 0;
          return (
            <div
              key={exit.id}
              className={`rounded-lg border px-3 py-2 text-xs ${
                smoky
                  ? 'border-red-800/80 bg-red-950/50 text-red-200'
                  : 'border-line bg-[#111512] text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-1 font-semibold">
                <span className="truncate">{exit.name.replace(' door', '')}</span>
                {smoky && <span className="text-[10px] font-bold uppercase text-red-300">Smoke</span>}
              </div>
              <div className="mt-1 flex items-baseline justify-between text-slate-400">
                <span>
                  Queue <strong className="text-white">{q}</strong>
                </span>
                <span>Out {outVia}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ClubDemo() {
  const isWide = useIsWideScreen();
  const [playing, setPlaying] = useState(true);
  const [cameraMode, setCameraMode] = useState<'whole' | 'blind'>('whole');
  const [soundOn, setSoundOn] = useState(false);
  /** On phones (<1024px), plays 'without' first, then automatically plays 'with'. */
  const [mobileStage, setMobileStage] = useState<'without' | 'with'>('without');

  const withoutRef = useRef<CrowdSimulation>(createCrowdSimulation('without', { count: DEMO_COUNT, seed: DEMO_SEED }));
  const withRef = useRef<CrowdSimulation>(createCrowdSimulation('with', { count: DEMO_COUNT, seed: DEMO_SEED }));

  const [withoutSnap, setWithoutSnap] = useState<CrowdSnapshot>(() => snapshotCrowd(withoutRef.current));
  const [withSnap, setWithSnap] = useState<CrowdSnapshot>(() => snapshotCrowd(withRef.current));

  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const mobileStageRef = useRef(mobileStage);
  mobileStageRef.current = mobileStage;
  const isWideRef = useRef(isWide);
  isWideRef.current = isWide;

  const beaconTimerRef = useRef(0);
  const beaconTurnRef = useRef(0);

  const restart = () => {
    withoutRef.current = createCrowdSimulation('without', { count: DEMO_COUNT, seed: DEMO_SEED });
    withRef.current = createCrowdSimulation('with', { count: DEMO_COUNT, seed: DEMO_SEED });
    setWithoutSnap(snapshotCrowd(withoutRef.current));
    setWithSnap(snapshotCrowd(withRef.current));
    setMobileStage('without');
    beaconTimerRef.current = 0;
    beaconTurnRef.current = 0;
    setPlaying(true);
  };

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let prevMs = performance.now();
    let uiAccum = 0;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        prevMs = nowMs;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.001, (nowMs - prevMs) / 1000));
      prevMs = nowMs;

      const wide = isWideRef.current;
      const wSim = withoutRef.current;
      const sSim = withRef.current;

      if (wide) {
        if (wSim.allOutAt === null) stepCrowd(wSim, dt);
        if (sSim.allOutAt === null) stepCrowd(sSim, dt);
      } else if (mobileStageRef.current === 'without') {
        if (wSim.allOutAt === null) {
          stepCrowd(wSim, dt);
        } else {
          // Automatically proceed to 'With SoundHalo' after 'Without' finishes on mobile
          setMobileStage('with');
        }
      } else {
        if (sSim.allOutAt === null) stepCrowd(sSim, dt);
      }

      // Spatialized wide-band exit bursts panned to their true side relative to the blind guest
      if (soundRef.current && (wide || mobileStageRef.current === 'with')) {
        beaconTimerRef.current += dt;
        const blind = sSim.agents[0];
        if (beaconTimerRef.current >= 1.55 && blind && blind.exitedAt === null) {
          beaconTimerRef.current = 0;
          const smokeSet = new Set(sSim.smoke);
          const openExits = DEFAULT_HALL.exits.filter((e) => !smokeSet.has(e.cell));
          if (openExits.length > 0) {
            const exit = openExits[beaconTurnRef.current % openExits.length];
            beaconTurnRef.current++;
            const dp = exitDoorPoint(exit, DEFAULT_HALL);
            const dx = dp.x - blind.x;
            const dz = dp.z - blind.z;
            // Listener right vector & forward vector from blind guest's yaw
            const sinY = Math.sin(blind.yaw);
            const cosY = Math.cos(blind.yaw);
            const relX = Math.max(-6, Math.min(6, (dx * -cosY + dz * sinY) / 2.2));
            const relZ = Math.max(-6, Math.min(6, -(dx * sinY + dz * cosY) / 2.2));
            playExitChime({ x: relX, z: relZ }, 0.28);
          }
        }
      }

      uiAccum += dt;
      if (uiAccum >= 0.08) {
        uiAccum = 0;
        setWithoutSnap(snapshotCrowd(wSim));
        setWithSnap(snapshotCrowd(sSim));
        if (wSim.allOutAt !== null && sSim.allOutAt !== null) {
          setPlaying(false);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const toggleSound = () => {
    if (!soundOn) unlockSpatialAudio();
    setSoundOn((v) => !v);
  };

  const bothFinished = withoutSnap.allOutAt !== null && withSnap.allOutAt !== null;

  return (
    <div className="min-h-screen bg-[#111412] text-slate-100">
      <header className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 border-b border-line px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <SoundHaloLogo className="h-7 w-7" />
            <span className="font-display text-lg font-bold text-white">SoundHalo</span>
          </a>
          <span className="text-sm text-slate-400">Club crowd demo · Demo club</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm font-medium text-slate-300">
          <a href="/?club-desk" className="hover:text-white hover:underline">
            Open club desk
          </a>
          <a href="/" className="hover:text-white hover:underline">
            Home
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-6 px-5 py-6 sm:px-8">
        {/* Intro + Controls */}
        <section className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-2xl space-y-1.5">
            <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
              Talking exits vs everyone rushing one door
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              Identical 80 people, speeds, starting spots, and fire timeline: fire starts near the stage at 0 s and smoke reaches the Main door at 12 s.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button className="min-h-10 px-5 text-sm" onClick={() => setPlaying((p) => !p)}>
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button tone="quiet" className="min-h-10 px-4 text-sm" onClick={restart}>
              Restart
            </Button>
            <Button
              tone={cameraMode === 'blind' ? 'main' : 'quiet'}
              className="min-h-10 px-4 text-sm"
              onClick={() => setCameraMode((m) => (m === 'whole' ? 'blind' : 'whole'))}
            >
              {cameraMode === 'blind' ? 'Whole club' : 'Follow the blind guest'}
            </Button>
            <Button
              tone={soundOn ? 'main' : 'quiet'}
              className="min-h-10 px-4 text-sm"
              onClick={toggleSound}
            >
              {soundOn ? 'Sound on' : 'Sound off'}
            </Button>
          </div>
        </section>

        {/* Timeline status banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-[#161c18] px-4 py-2.5 text-sm text-slate-300">
          <span>
            {Math.max(withoutSnap.time, withSnap.time) < 12
              ? 'Stage fire active (0–12 s) — watch the Main door queue build without SoundHalo.'
              : 'Main door filled with smoke at 12 s — people queued at Main door must turn around.'}
          </span>
          {soundOn && (
            <span className="text-xs font-medium text-green-300">
              Wide-band exit bursts panned relative to the blind guest
            </span>
          )}
        </div>

        {/* Mobile sequential switcher (<1024px) */}
        {!isWide && (
          <div className="flex gap-2" role="tablist" aria-label="Simulation mode">
            <button
              type="button"
              role="tab"
              aria-selected={mobileStage === 'without'}
              onClick={() => setMobileStage('without')}
              className={`flex-1 cursor-pointer rounded-xl border px-3 py-2.5 text-sm font-semibold ${
                mobileStage === 'without'
                  ? 'border-amber-400 bg-amber-950/50 text-white'
                  : 'border-line bg-[#151a17] text-slate-300'
              }`}
            >
              1. Without SoundHalo ({withoutSnap.outCount}/{withoutSnap.total})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileStage === 'with'}
              onClick={() => setMobileStage('with')}
              className={`flex-1 cursor-pointer rounded-xl border px-3 py-2.5 text-sm font-semibold ${
                mobileStage === 'with'
                  ? 'border-green-400 bg-green-950/50 text-white'
                  : 'border-line bg-[#151a17] text-slate-300'
              }`}
            >
              2. With SoundHalo ({withSnap.outCount}/{withSnap.total})
            </button>
          </div>
        )}

        {/* 3D Club panels: side-by-side on desktop (1400px), sequential on phone (390px) */}
        {isWide ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel
              title="Without SoundHalo"
              subtitle="75% head for the Main door they came in by; 25% take the nearest visible door."
              snap={withoutSnap}
              cameraMode={cameraMode}
              accent="amber"
            />
            <Panel
              title="With SoundHalo"
              subtitle="Talking exits and load balancing spread people across all four clear doors immediately."
              snap={withSnap}
              cameraMode={cameraMode}
              accent="green"
            />
          </div>
        ) : mobileStage === 'without' ? (
          <Panel
            title="Without SoundHalo"
            subtitle="75% head for the Main door they came in by; 25% take the nearest visible door."
            snap={withoutSnap}
            cameraMode={cameraMode}
            accent="amber"
          />
        ) : (
          <Panel
            title="With SoundHalo"
            subtitle="Talking exits and load balancing spread people across all four clear doors immediately."
            snap={withSnap}
            cameraMode={cameraMode}
            accent="green"
          />
        )}

        {/* Honest computed finish summary */}
        {bothFinished && (
          <section
            aria-live="polite"
            className="grid gap-4 rounded-2xl border border-line bg-[#161d18] p-5 sm:grid-cols-2"
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">Without SoundHalo</p>
              <p className="font-display mt-1 text-2xl font-bold text-white">
                All out in {withoutSnap.allOutAt!.toFixed(1)} s
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-green-300">With SoundHalo</p>
              <p className="font-display mt-1 text-2xl font-bold text-white">
                All out in {withSnap.allOutAt!.toFixed(1)} s
              </p>
            </div>
          </section>
        )}

        <p className="text-xs text-slate-400">
          Simple simulation with invented people. Not a prediction and not a fire-safety test.
        </p>
      </main>
    </div>
  );
}
