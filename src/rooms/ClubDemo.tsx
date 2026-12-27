import { useEffect, useRef, useState } from 'react';
import { DEFAULT_HALL } from '../shared/hall';
import {
  createCrowdSimulation,
  exitDoorPoint,
  median,
  runFullSimulation,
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
const PARTY_DURATION_SEC = 4.0;
const BATCH_CROWDS = 60;
const COMPLIANCE_OPTIONS = [1.0, 0.7, 0.4] as const;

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
  partyPhase,
  talkingExits,
  cameraMode,
  accent,
}: {
  title: string;
  subtitle: string;
  snap: CrowdSnapshot;
  partyPhase: boolean;
  talkingExits: boolean;
  cameraMode: 'whole' | 'blind';
  accent: 'amber' | 'green';
}) {
  const visibleSmoke = partyPhase ? [] : snap.smoke;
  const smokeSet = new Set(visibleSmoke);
  const done = !partyPhase && snap.allOutAt !== null;

  return (
    <section className="flex flex-col space-y-3 rounded-2xl border border-line bg-[#151a17] p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold text-white">{title}</h2>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-3 text-sm font-semibold">
          <span className="font-mono text-slate-200">{formatSeconds(partyPhase ? 0 : snap.time)}</span>
          <span
            className={`rounded-md px-2.5 py-0.5 text-xs font-bold ${
              partyPhase
                ? 'bg-indigo-950/80 text-indigo-200'
                : done
                  ? accent === 'green'
                    ? 'bg-green-900/70 text-green-200'
                    : 'bg-amber-900/70 text-amber-200'
                  : 'bg-[#1f2722] text-slate-200'
            }`}
          >
            {partyPhase
              ? 'Party before fire'
              : done
                ? `All out in ${snap.allOutAt!.toFixed(1)} s`
                : `${snap.outCount} / ${snap.total} out`}
          </span>
        </div>
      </div>

      <div className="h-[270px] w-full sm:h-[340px] lg:h-[390px]">
        <LazyClub
          hall={DEFAULT_HALL}
          smoke={visibleSmoke}
          closedExits={snap.closedExits}
          agents={snap.agents}
          cameraMode={cameraMode}
          partyPhase={partyPhase}
          talkingExits={talkingExits}
          className="h-full w-full border border-line"
        />
      </div>

      {/* Queue count per door */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DEFAULT_HALL.exits.map((exit) => {
          const smoky = smokeSet.has(exit.cell);
          const q = partyPhase ? 0 : snap.queues[exit.id] ?? 0;
          const outVia = partyPhase ? 0 : snap.exitedByDoor[exit.id] ?? 0;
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

interface BatchResult {
  done: number;
  total: number;
  withoutMedian: number | null;
  withMedian: number | null;
}

export function ClubDemo() {
  const isWide = useIsWideScreen();
  const [playing, setPlaying] = useState(true);
  const [cameraMode, setCameraMode] = useState<'whole' | 'blind'>('whole');
  const [soundOn, setSoundOn] = useState(false);
  const [compliance, setCompliance] = useState<number>(0.7);
  const [partyPhase, setPartyPhase] = useState(true);
  const [mobileStage, setMobileStage] = useState<'without' | 'with'>('without');

  const withoutRef = useRef<CrowdSimulation>(createCrowdSimulation('without', { count: DEMO_COUNT, seed: DEMO_SEED }));
  const withRef = useRef<CrowdSimulation>(
    createCrowdSimulation('with', { count: DEMO_COUNT, seed: DEMO_SEED, compliance: 0.7 }),
  );
  const partyElapsedRef = useRef(0);

  const [withoutSnap, setWithoutSnap] = useState<CrowdSnapshot>(() => snapshotCrowd(withoutRef.current));
  const [withSnap, setWithSnap] = useState<CrowdSnapshot>(() => snapshotCrowd(withRef.current));

  const [batch, setBatch] = useState<BatchResult>({
    done: 0,
    total: BATCH_CROWDS,
    withoutMedian: null,
    withMedian: null,
  });

  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const mobileStageRef = useRef(mobileStage);
  mobileStageRef.current = mobileStage;
  const isWideRef = useRef(isWide);
  isWideRef.current = isWide;

  const beaconTimerRef = useRef(0);
  const beaconTurnRef = useRef(0);

  const resetWithCompliance = (nextCompliance: number) => {
    withoutRef.current = createCrowdSimulation('without', { count: DEMO_COUNT, seed: DEMO_SEED });
    withRef.current = createCrowdSimulation('with', {
      count: DEMO_COUNT,
      seed: DEMO_SEED,
      compliance: nextCompliance,
    });
    partyElapsedRef.current = 0;
    setPartyPhase(true);
    setWithoutSnap(snapshotCrowd(withoutRef.current));
    setWithSnap(snapshotCrowd(withRef.current));
    setMobileStage('without');
    beaconTimerRef.current = 0;
    beaconTurnRef.current = 0;
    setPlaying(true);
  };

  const restart = () => resetWithCompliance(compliance);

  const selectCompliance = (next: number) => {
    setCompliance(next);
    resetWithCompliance(next);
  };

  // Compute the 60-crowd real median incrementally in small pieces so the 3D scene stays smooth
  useEffect(() => {
    let cancelled = false;
    let timerId = 0;
    const withoutTimes: number[] = [];
    const withTimes: number[] = [];
    let index = 0;

    setBatch({ done: 0, total: BATCH_CROWDS, withoutMedian: null, withMedian: null });

    const runChunk = () => {
      if (cancelled) return;
      const chunkEnd = Math.min(BATCH_CROWDS, index + 2);
      for (; index < chunkEnd; index++) {
        const seed = DEMO_SEED + index * 97;
        const rWithout = runFullSimulation('without', { count: DEMO_COUNT, seed, maxSeconds: 120 });
        const rWith = runFullSimulation('with', { count: DEMO_COUNT, seed, compliance, maxSeconds: 120 });
        withoutTimes.push(rWithout.allOutAt ?? rWithout.time);
        withTimes.push(rWith.allOutAt ?? rWith.time);
      }

      setBatch({
        done: index,
        total: BATCH_CROWDS,
        withoutMedian: median(withoutTimes),
        withMedian: median(withTimes),
      });

      if (index < BATCH_CROWDS) {
        timerId = window.setTimeout(runChunk, 16);
      }
    };

    timerId = window.setTimeout(runChunk, 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [compliance]);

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

      // 4 seconds of party before the fire: keep simulation time at 0
      if (partyElapsedRef.current < PARTY_DURATION_SEC) {
        partyElapsedRef.current += dt;
        if (partyElapsedRef.current >= PARTY_DURATION_SEC) {
          setPartyPhase(false);
        }
        return;
      }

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

  const bothFinished = !partyPhase && withoutSnap.allOutAt !== null && withSnap.allOutAt !== null;
  const pct = Math.round(compliance * 100);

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
              Identical 80 people, speeds, starting spots, and fire timeline. First 4 s of party, then the fire starts near the stage at 0 s and smoke reaches the Main door at 12 s. Only clear exits make sound; a smoky or closed door stays silent so sound never pulls people towards smoke.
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

        {/* Compliance selector + Timeline status */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-[#161c18] px-4 py-3 text-sm text-slate-300">
          <span>
            {partyPhase
              ? 'Party before the fire. Lights move and people dance and drink. Simulation clock starts at 0.0 s when the fire begins.'
              : Math.max(withoutSnap.time, withSnap.time) < 12
                ? 'Stage fire active (0 to 12 s). Room lights are on. Watch the Main door queue build without SoundHalo.'
                : 'Main door filled with smoke at 12 s. People queued at the Main door must turn around.'}
          </span>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How many follow the sound">
            <span className="text-xs font-semibold text-slate-300">How many follow the sound:</span>
            {COMPLIANCE_OPTIONS.map((opt) => {
              const active = Math.abs(compliance - opt) < 0.01;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectCompliance(opt)}
                  className={`cursor-pointer rounded-lg border px-3 py-1 text-xs font-bold transition ${
                    active
                      ? 'border-green-400 bg-green-950/70 text-green-200'
                      : 'border-line bg-[#111512] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {Math.round(opt * 100)} %
                </button>
              );
            })}
          </div>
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
              1. Without SoundHalo ({partyPhase ? 0 : withoutSnap.outCount}/{withoutSnap.total})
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
              2. With SoundHalo ({partyPhase ? 0 : withSnap.outCount}/{withSnap.total})
            </button>
          </div>
        )}

        {/* 3D Club panels: side-by-side on desktop (1400px), sequential on phone (390px) */}
        {isWide ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel
              title="Without SoundHalo"
              subtitle="Plain exit signs only. 75% head for the Main door they came in by; 25% take the nearest door."
              snap={withoutSnap}
              partyPhase={partyPhase}
              talkingExits={false}
              cameraMode={cameraMode}
              accent="amber"
            />
            <Panel
              title="With SoundHalo"
              subtitle={`${pct}% follow the talking exits across all clear doors; ${100 - pct}% behave as in the first run.`}
              snap={withSnap}
              partyPhase={partyPhase}
              talkingExits={true}
              cameraMode={cameraMode}
              accent="green"
            />
          </div>
        ) : mobileStage === 'without' ? (
          <Panel
            title="Without SoundHalo"
            subtitle="Plain exit signs only. 75% head for the Main door they came in by; 25% take the nearest door."
            snap={withoutSnap}
            partyPhase={partyPhase}
            talkingExits={false}
            cameraMode={cameraMode}
            accent="amber"
          />
        ) : (
          <Panel
            title="With SoundHalo"
            subtitle={`${pct}% follow the talking exits across all clear doors; ${100 - pct}% behave as in the first run.`}
            snap={withSnap}
            partyPhase={partyPhase}
            talkingExits={true}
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
              <p className="text-xs font-semibold uppercase tracking-wider text-green-300">
                With SoundHalo ({pct}% follow the sound)
              </p>
              <p className="font-display mt-1 text-2xl font-bold text-white">
                All out in {withSnap.allOutAt!.toFixed(1)} s
              </p>
            </div>
          </section>
        )}

        {/* Real 60-crowd median comparison */}
        <section className="rounded-2xl border border-line bg-[#151b17] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-white">The same test with 60 different crowds</h2>
            <span className="text-xs text-slate-400">
              {batch.done < batch.total
                ? `Computing ${batch.done} / ${batch.total} crowds...`
                : `Real median of ${batch.total} crowds (${pct}% follow the sound)`}
            </span>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-[#111512] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">Without SoundHalo</p>
              <p className="font-display mt-1 text-2xl font-bold text-white">
                {batch.withoutMedian !== null ? `Median ${batch.withoutMedian.toFixed(1)} s` : '...'}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-[#111512] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-green-300">
                With SoundHalo ({pct}%)
              </p>
              <p className="font-display mt-1 text-2xl font-bold text-white">
                {batch.withMedian !== null ? `Median ${batch.withMedian.toFixed(1)} s` : '...'}
              </p>
            </div>
          </div>
        </section>

        <p className="text-xs text-slate-400">
          Simple simulation with invented people. Not a prediction and not a fire-safety test.
        </p>
      </main>
    </div>
  );
}
