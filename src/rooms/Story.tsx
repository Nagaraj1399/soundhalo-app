import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_LAYOUT } from '../shared/building';
import { SoundHaloLogo } from '../lib/logo';
import { playFireExitChime, unlockSpatialAudio } from '../lib/soundway';
import { unlockSound, wakeTone } from '../lib/wake';
import { LazyTwin } from '../twin/LazyTwin';
import { STORY_DURATION, storySoundCues, storyStateAt } from '../twin/story';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.min(STORY_DURATION, Math.floor(sec)));
  return `0:${String(s).padStart(2, '0')}`;
}

/** Full-screen 34-second interactive escape story with Play, Pause, Restart, optional spatial audio, and real text captions. */
export function Story() {
  const initialT = useMemo(() => {
    const raw = new URLSearchParams(location.search).get('t');
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? Math.max(0, Math.min(STORY_DURATION, parsed)) : 0;
  }, []);

  const [time, setTime] = useState(initialT);
  const [playing, setPlaying] = useState(true);
  const [soundOn, setSoundOn] = useState(false);

  const cues = useMemo(() => storySoundCues(DEFAULT_LAYOUT), []);
  const firedRef = useRef<Set<string>>(new Set());
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  // Mark cues before initialT as already fired
  useEffect(() => {
    const s = new Set<string>();
    for (const c of cues) {
      if (c.at < initialT) s.add(c.id);
    }
    firedRef.current = s;
  }, [cues, initialT]);

  // Playback timer
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setTime((prev) => {
        const next = prev + dt;
        if (next >= STORY_DURATION) {
          setPlaying(false);
          return STORY_DURATION;
        }
        return next;
      });
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [playing]);

  // Trigger real wake tone, HRTF-panned chime, and spoken instructions when sound is enabled
  useEffect(() => {
    if (!soundOn || !playing) return;
    for (const cue of cues) {
      if (time >= cue.at && !firedRef.current.has(cue.id)) {
        firedRef.current.add(cue.id);
        if (cue.kind === 'wake') {
          wakeTone();
        } else if (cue.kind === 'chime' && cue.side) {
          playFireExitChime(cue.side);
        } else if (cue.kind === 'speak' && cue.text && 'speechSynthesis' in window) {
          const u = new SpeechSynthesisUtterance(cue.text);
          u.lang = 'en-IN';
          speechSynthesis.cancel();
          speechSynthesis.speak(u);
        }
      }
    }
  }, [cues, playing, soundOn, time]);

  useEffect(() => () => {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);

  const frame = storyStateAt(time, DEFAULT_LAYOUT);

  const togglePlay = () => {
    if (time >= STORY_DURATION - 0.05) {
      firedRef.current.clear();
      setTime(0);
      setPlaying(true);
      return;
    }
    setPlaying((p) => {
      if (p && 'speechSynthesis' in window) speechSynthesis.cancel();
      return !p;
    });
  };

  const restart = () => {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    firedRef.current.clear();
    setTime(0);
    setPlaying(true);
  };

  const toggleSound = () => {
    setSoundOn((prev) => {
      const next = !prev;
      if (next) {
        unlockSound();
        unlockSpatialAudio();
        // Avoid replaying past cues when unmuting mid-story
        const s = new Set<string>();
        for (const c of cues) {
          if (c.at < time) s.add(c.id);
        }
        firedRef.current = s;
      } else if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
      }
      return next;
    });
  };

  const seekTo = (nextTime: number) => {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    const clamped = Math.max(0, Math.min(STORY_DURATION, nextTime));
    const s = new Set<string>();
    for (const c of cues) {
      if (c.at < clamped) s.add(c.id);
    }
    firedRef.current = s;
    setTime(clamped);
  };

  return (
    <div className="flex h-screen min-h-[600px] flex-col bg-[#0d1210] text-slate-100">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <a href="/" className="flex items-center gap-2 whitespace-nowrap">
            <SoundHaloLogo className="h-6 w-6" />
            <span className="font-display text-base font-bold sm:text-lg">SoundHalo</span>
          </a>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <h1 className="font-display text-base font-semibold text-slate-200 sm:text-lg">Escape story</h1>
        </div>
        <div className="flex items-center gap-4 text-sm font-medium">
          <a href="/?demo" className="whitespace-nowrap text-slate-200 underline hover:text-white">
            Try the live drill
          </a>
          <a href="/" className="hidden whitespace-nowrap text-slate-400 hover:text-white hover:underline sm:inline">
            Home
          </a>
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <LazyTwin
            layout={DEFAULT_LAYOUT}
            smoke={frame.smoke}
            route={frame.route}
            selectedRoom={frame.room}
            storyTime={time}
            storyCamera="cinema"
            className="h-full w-full rounded-none"
          />

          {frame.title && (
            <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center px-4">
              <div className="rounded-xl border border-brand-500/60 bg-[#0d1210]/95 px-6 py-4 text-center">
                <p className="font-display text-3xl font-bold text-white sm:text-4xl">{frame.title}</p>
                <div className="pointer-events-auto mt-3 flex flex-wrap justify-center gap-3">
                  <a
                    href="/?demo"
                    className="inline-flex min-h-11 items-center rounded-full bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600"
                  >
                    Try the live drill
                  </a>
                  <button
                    type="button"
                    onClick={restart}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-slate-500 bg-[#181d1a] px-5 text-sm font-semibold text-slate-100 hover:border-slate-300"
                  >
                    Watch again
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom captions + compact playback bar (never overlaps the center of the 3D scene) */}
        <section aria-label="Story captions and controls" className="shrink-0 border-t border-line bg-[#111412] px-4 py-3.5 sm:px-6">
          <div className="mx-auto max-w-4xl space-y-3">
            <p
              role="status"
              aria-live="polite"
              className="h-14 overflow-hidden text-lg font-semibold leading-snug text-white sm:h-16 sm:text-xl"
            >
              {frame.caption}
            </p>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={togglePlay}
                className="min-h-11 cursor-pointer rounded-full bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600"
              >
                {playing ? 'Pause' : time >= STORY_DURATION - 0.05 ? 'Play again' : 'Play'}
              </button>
              <button
                type="button"
                onClick={restart}
                className="min-h-11 cursor-pointer rounded-full border border-slate-500 bg-[#181d1a] px-4 text-sm font-semibold text-slate-100 hover:border-slate-300"
              >
                Restart
              </button>
              <button
                type="button"
                aria-pressed={soundOn}
                onClick={toggleSound}
                className={`min-h-11 cursor-pointer rounded-full border px-4 text-sm font-semibold ${
                  soundOn
                    ? 'border-brand-500 bg-brand-500/20 text-brand-200'
                    : 'border-slate-500 bg-[#181d1a] text-slate-100 hover:border-slate-300'
                }`}
              >
                {soundOn ? 'Sound on' : 'Sound off'}
              </button>

              <label className="flex min-w-[160px] flex-1 items-center gap-2.5 text-xs font-medium text-slate-300 sm:text-sm">
                <span className="sr-only">Story timeline position</span>
                <input
                  type="range"
                  min={0}
                  max={STORY_DURATION}
                  step={0.1}
                  value={time}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="h-2 w-full cursor-pointer accent-[#47802f]"
                />
                <span className="shrink-0 tabular-nums text-slate-300">
                  {formatSec(time)} / {formatSec(STORY_DURATION)}
                </span>
              </label>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
