import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  HELP_REASONS,
  exitsFor,
  isRoom,
  layoutRooms,
  routeSteps,
  type GuestMode,
  type GuestView,
  type HelpReason,
  type Lang,
  type Layout,
  type Route,
} from '../shared/building';
import {
  FEEL_LESSONS,
  feelCycleMs,
  feelPattern,
  feelSegments,
  feelSummary,
  supportsVibration,
  type FeelLesson,
  type FeelOptions,
  type FeelSegment,
} from '../shared/feel';
import { describeHazard, type Hazard } from '../shared/hazard';
import {
  createWalk,
  resetForNextExit,
  stepForward,
  targetChimePos,
  turnLeft,
  turnRight,
  walkCueText,
  walkerCoords,
  type WalkState,
} from '../shared/walk';
import { blobToBase64 } from '../lib/audio';
import {
  playDoorTick,
  playExitChime,
  playFireExitChime,
  playFootstep,
  playWallThud,
  unlockSpatialAudio,
} from '../lib/soundway';
import { unlockSound, wakeTone } from '../lib/wake';
import { holdScreenAwake } from '../lib/listener-screen';
import { LazyTwin } from '../twin/LazyTwin';
import { Button, Shell } from './ui';

const MAX_ASK_MS = 6000;
const HELP_CANCEL_MS = 10_000;

interface PracticeStep {
  exit: 'A' | 'B';
  exitNum: 1 | 2;
  stepNum: number;
  stepTotal: number;
  text: string;
  spoken: string;
}

function buildPracticeSteps(room: string, lang: Lang, layout: Layout): PracticeStep[] {
  const [toA, toB] = exitsFor(room, layout);
  const hi = lang === 'hi';
  const routes: { exit: 'A' | 'B'; exitNum: 1 | 2; route: Route }[] = [
    { exit: 'A', exitNum: 1, route: toA },
    { exit: 'B', exitNum: 2, route: toB },
  ];
  return routes.flatMap(({ exit, exitNum, route }) => {
    const steps = routeSteps(route, lang);
    return steps.map((text, i) => {
      const intro =
        i === 0
          ? hi
            ? exitNum === 1
              ? 'पहला रास्ता, सीढ़ी A की ओर, अगर सीढ़ी B बंद हो।'
              : 'दूसरा रास्ता, सीढ़ी B की ओर, अगर सीढ़ी A बंद हो।'
            : exitNum === 1
              ? 'First exit, to stairs A, if stairs B is blocked.'
              : 'Second exit, to stairs B, if stairs A is blocked.'
          : '';
      const count = hi ? `कदम ${i + 1}, कुल ${steps.length} में से।` : `Step ${i + 1} of ${steps.length}.`;
      const spoken = [intro, count, `${text}${hi ? '।' : '.'}`].filter(Boolean).join(' ');
      return { exit, exitNum, stepNum: i + 1, stepTotal: steps.length, text, spoken };
    });
  });
}

function directionHint(rel: { x: number; z: number }, exit: 'A' | 'B', lang: Lang): string {
  const hi = lang === 'hi';
  if (rel.z < 0 && Math.abs(rel.x) <= Math.abs(rel.z) * 0.55) {
    return hi ? `सीढ़ी ${exit} सीधा आगे है।` : `Stairs ${exit} straight ahead.`;
  }
  if (rel.z > 0 && Math.abs(rel.x) <= Math.abs(rel.z) * 0.55) {
    return hi ? `सीढ़ी ${exit} आपके पीछे है।` : `Stairs ${exit} is behind you.`;
  }
  if (rel.x < 0) {
    return hi ? `सीढ़ी ${exit} आपके बाएँ है।` : `Stairs ${exit} is on your left.`;
  }
  return hi ? `सीढ़ी ${exit} आपके दाएँ है।` : `Stairs ${exit} is on your right.`;
}

/** Visual animated buzz bars for deafblind vibration patterns (shows exact timing on screen too). */
function BuzzBars({
  segments,
  active = true,
  onAlertBg = false,
}: {
  segments: FeelSegment[];
  active?: boolean;
  onAlertBg?: boolean;
}) {
  const [elapsed, setElapsed] = useState(0);
  const totalMs = Math.max(1, segments.reduce((sum, s) => sum + s.ms, 0));

  useEffect(() => {
    if (!active) {
      setElapsed(0);
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      setElapsed((now - start) % totalMs);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [active, totalMs]);

  let cursor = 0;
  const pulses = segments.map((seg, idx) => {
    const startMs = cursor;
    cursor += seg.ms;
    const isNow = active && elapsed >= startMs && elapsed < cursor;
    return { seg, idx, isNow };
  });

  const activePulse = pulses.find((p) => p.isNow && p.seg.kind !== 'gap');
  const progressPct = active ? Math.min(100, (elapsed / totalMs) * 100) : 0;

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 ${
        onAlertBg ? 'border-white/35 bg-black/25 text-white' : 'border-line bg-card'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
        <span>Vibration pattern</span>
        <span>{activePulse?.seg.label ?? (active ? 'Pause' : 'Ready')}</span>
      </div>
      <div className="relative flex h-9 items-end gap-1 overflow-hidden rounded-lg bg-black/25 px-2 py-1.5">
        {pulses.map(({ seg, idx, isNow }) => {
          const widthGrow = Math.max(1, Math.round(seg.ms / 120));
          if (seg.kind === 'gap') {
            return <div key={idx} style={{ flexGrow: widthGrow }} className="h-1 rounded bg-white/15" />;
          }
          const hCls =
            seg.kind === 'very_long'
              ? 'h-full'
              : seg.kind === 'long'
                ? 'h-5/6'
                : 'h-3/5';
          const colCls =
            seg.kind === 'very_long'
              ? isNow
                ? 'bg-amber-300'
                : 'bg-amber-400/60'
              : seg.kind === 'long'
                ? isNow
                  ? 'bg-emerald-300'
                  : 'bg-emerald-400/60'
                : isNow
                  ? 'bg-white'
                  : 'bg-white/60';
          return (
            <div
              key={idx}
              style={{ flexGrow: widthGrow }}
              className={`${hCls} ${colCls} rounded-sm transition-transform duration-75 ${isNow ? 'scale-y-105' : ''}`}
            />
          );
        })}
        {active && (
          <div
            aria-hidden="true"
            style={{ left: `${progressPct}%` }}
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/90"
          />
        )}
      </div>
    </div>
  );
}

export function HotelGuest({
  code,
  room: preset,
  auto,
  presetNoStairs = false,
  presetToken = null,
  startWalk = false,
}: {
  code: string;
  room: string | null;
  auto: GuestMode | null;
  presetNoStairs?: boolean;
  presetToken?: string | null;
  startWalk?: boolean;
}) {
  const [layout, setLayout] = useState<Layout>(DEFAULT_LAYOUT);
  const [room, setRoom] = useState(preset && isRoom(preset, DEFAULT_LAYOUT) ? preset : '');
  const [token, setToken] = useState<string | null>(presetToken);
  const [mode, setMode] = useState<GuestMode>(auto ?? 'hear');
  const [noStairs, setNoStairs] = useState(presetNoStairs);
  const [lang, setLang] = useState<Lang>('en');
  const [view, setView] = useState<GuestView | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [practising, setPractising] = useState(false);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [repeatTick, setRepeatTick] = useState(0);
  const [practised, setPractised] = useState(false);

  // Deafblind "Learn the buzzes" state
  const [buzzLearning, setBuzzLearning] = useState(false);
  const [activeLesson, setActiveLesson] = useState<FeelLesson>(FEEL_LESSONS[0]);
  const [lessonPlaying, setLessonPlaying] = useState(false);

  // Help-at-any-time state
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpSending, setHelpSending] = useState(false);
  const [helpError, setHelpError] = useState<string | null>(null);
  const [cancelLeft, setCancelLeft] = useState(0);

  // Sound walk state (before a fire only)
  const [walk, setWalk] = useState<WalkState | null>(null);
  const [walkNote, setWalkNote] = useState('');
  const [walkStepsShown, setWalkStepsShown] = useState<string[] | null>(null);
  const walkResetTimer = useRef<number | null>(null);
  const walkChimeTimer = useRef<number | null>(null);
  const autoWalkOpened = useRef(false);

  // Voice Q&A state (before a fire only)
  const [recording, setRecording] = useState(false);
  const [asking, setAsking] = useState(false);
  const [qa, setQa] = useState<{ heard: string; answer: string } | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const stopAskRef = useRef<((cancel?: boolean) => void) | null>(null);

  // 'Is this siren real?' check state (covered screen only)
  const [sirenChecking, setSirenChecking] = useState(false);
  const [sirenResult, setSirenResult] = useState<{
    ok: boolean;
    sampleLabel?: string;
    headline: string;
    detail: string;
    items: { id: string; title: string; publishedAt: number; link: string }[];
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const spoken = useRef<string | null>(null);
  const alarmAt = useRef(0);
  const helperRef = useRef<string | null>(null);
  const helpHelperRef = useRef<string | null>(null);
  const alarmRef = useRef(false);
  const safeBtnRef = useRef<HTMLButtonElement | null>(null);
  const routeChangedRef = useRef(false);

  const canVibrate = supportsVibration();
  const hi = lang === 'hi';
  const activeLayout = view?.layout ?? layout;
  const activeRoom = view?.room || room;
  const activeMode = view?.mode ?? mode;
  const activeNoStairs = view?.noStairs ?? noStairs;
  const availableRooms = layoutRooms(activeLayout);

  const say = useCallback(
    (words: string, onEnd?: () => void) => {
      if (!('speechSynthesis' in window)) {
        onEnd?.();
        return;
      }
      const u = new SpeechSynthesisUtterance(words);
      u.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      if (onEnd) {
        u.onend = () => onEnd();
        u.onerror = () => onEnd();
      }
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    },
    [lang],
  );

  // Sync presetToken when switched from parent (e.g. Live drill guest switcher)
  useEffect(() => {
    if (presetToken && presetToken !== token) {
      setToken(presetToken);
      setView(null);
      setHelpOpen(false);
      setBuzzLearning(false);
      setPractising(false);
      setWalk(null);
    }
  }, [presetToken, token]);

  // Load this hotel's current floor rooms before joining.
  useEffect(() => {
    let alive = true;
    fetch(`/api/hotel/${code}/layout`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { layout?: Layout } | null) => {
        if (!alive || !data?.layout) return;
        setLayout(data.layout);
        if (preset && isRoom(preset, data.layout)) {
          setRoom(preset);
        } else {
          setRoom((prev) => (prev && isRoom(prev, data.layout!) ? prev : ''));
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [code, preset]);

  const join = async (m: GuestMode) => {
    setError(null);
    unlockSound();
    unlockSpatialAudio();
    if (m === 'hear' && !startWalk) say(lang === 'hi' ? 'आप सुरक्षा सूची में हैं।' : 'You are covered.');
    if (m === 'feel' && canVibrate) navigator.vibrate([180, 120, 180]);
    try {
      const r = await fetch(`/api/hotel/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room, mode: m, noStairs }),
      });
      const b = (await r.json()) as { token?: string; error?: string };
      if (!r.ok || !b.token) throw new Error(b.error ?? 'Could not join.');
      setMode(m);
      setToken(b.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not join.');
    }
  };

  const joined = useRef(false);
  useEffect(() => {
    if (presetToken || !auto || !room || joined.current) return;
    joined.current = true;
    void join(auto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    const release = holdScreenAwake();
    const es = new EventSource(`/api/hotel/${code}/stream?token=${token}`);
    let last = Date.now();
    const alive = () => { last = Date.now(); setLive(true); };
    es.onmessage = (e) => {
      alive();
      const next = JSON.parse(e.data) as GuestView;
      setView(next);
      setRoom(next.room);
      setMode(next.mode);
      setNoStairs(next.noStairs);
    };
    es.addEventListener('beat', alive);
    const t = window.setInterval(() => { if (Date.now() - last > 12_000) setLive(false); }, 1000);
    return () => { es.close(); release(); window.clearInterval(t); };
  }, [token, code]);

  const clearWalkTimers = useCallback(() => {
    if (walkResetTimer.current !== null) {
      window.clearTimeout(walkResetTimer.current);
      walkResetTimer.current = null;
    }
    if (walkChimeTimer.current !== null) {
      window.clearTimeout(walkChimeTimer.current);
      walkChimeTimer.current = null;
    }
  }, []);

  useEffect(() => () => {
    stopAskRef.current?.(true);
    clearWalkTimers();
  }, [clearWalkTimers]);

  const route = view?.route ?? null;
  const hazard: Hazard = view?.hazard ?? 'fire';
  const hazardStartedAt = view?.hazardStartedAt ?? null;
  const danger = !!view?.alarm && !view.safe && !!route;

  // Tick every 1 second during an earthquake so the 45-second drop/cover/hold phase transitions automatically
  useEffect(() => {
    if (!danger || hazard !== 'earthquake' || !hazardStartedAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [danger, hazard, hazardStartedAt]);

  const elapsedMs = hazard === 'earthquake' && hazardStartedAt ? Math.max(0, nowMs - hazardStartedAt) : 0;
  const info =
    danger && route
      ? describeHazard({
          hazard,
          route,
          lang,
          changed: routeChangedRef.current,
          noStairs: activeNoStairs,
          tsunamiPlan: view?.tsunamiPlan ?? null,
          elapsedMs,
        })
      : null;

  const words = danger && route && info ? `${hazard}|${info.phase}|${info.steps.join('|')}` : null;
  const helper = view?.helper ?? null;
  helperRef.current = helper;
  alarmRef.current = !!view?.alarm;

  // Focus 'I am safe' WITHOUT scrolling so 'Leave now' / 'Stay inside' is always fully visible at the top!
  useEffect(() => {
    if (!danger) return;
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    const id = window.requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      safeBtnRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(id);
  }, [danger, words]);

  // 10-second cancel countdown for active help request
  const activeHelp = view?.help ?? null;
  useEffect(() => {
    if (!activeHelp) {
      setCancelLeft(0);
      return;
    }
    const update = () => {
      const msLeft = Math.max(0, HELP_CANCEL_MS - (Date.now() - activeHelp.createdAt));
      setCancelLeft(Math.ceil(msLeft / 1000));
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [activeHelp]);

  // Announce when a staff member is assigned to an active help request
  useEffect(() => {
    const hName = activeHelp?.helper ?? null;
    if (hName && hName !== helpHelperRef.current) {
      helpHelperRef.current = hName;
      navigator.vibrate?.([140, 100, 140]);
      if (activeMode === 'hear') {
        say(hi ? `${hName} आपके कमरे में आ रहे हैं।` : `${hName} is coming to your room.`);
      }
    } else if (!activeHelp) {
      helpHelperRef.current = null;
    }
  }, [activeHelp, activeMode, hi, say]);

  const markPractisedOnServer = useCallback(async () => {
    setPractised(true);
    if (!token) return;
    try {
      const r = await fetch(`/api/hotel/${code}/practised`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!r.ok) throw new Error();
    } catch {
      setError(hi ? 'होटल को अभ्यास की सूचना नहीं मिली।' : 'The hotel could not be told you practised.');
    }
  }, [code, hi, token]);

  const startSoundWalk = useCallback(() => {
    if (!isRoom(activeRoom, activeLayout) || view?.alarm) return;
    setError(null);
    setPractising(false);
    setBuzzLearning(false);
    setWalkStepsShown(null);
    clearWalkTimers();
    unlockSound();
    unlockSpatialAudio();
    const w = createWalk(activeRoom, activeLayout, 'A');
    setWalk(w);
    const rel = targetChimePos(w);
    const intro = hi
      ? `कमरा ${activeRoom} के दरवाज़े पर। ${directionHint(rel, 'A', lang)}`
      : `At room ${activeRoom} door, facing the corridor. ${directionHint(rel, 'A', lang)}`;
    setWalkNote(intro);
    playExitChime(rel);
    say(intro);
  }, [activeLayout, activeRoom, clearWalkTimers, hi, lang, say, view?.alarm]);

  // Open straight into Sound Walk when launched from Home screen's "Walk room 209 by sound"
  useEffect(() => {
    if (!startWalk || !token || autoWalkOpened.current || view?.alarm || !isRoom(activeRoom, activeLayout)) return;
    autoWalkOpened.current = true;
    const w = createWalk(activeRoom, activeLayout, 'A');
    setWalk(w);
    const rel = targetChimePos(w);
    setWalkNote(
      hi
        ? `कमरा ${activeRoom} के दरवाज़े पर। ${directionHint(rel, 'A', lang)}`
        : `At room ${activeRoom} door, facing the corridor. ${directionHint(rel, 'A', lang)}`,
    );
  }, [activeLayout, activeRoom, hi, lang, startWalk, token, view?.alarm]);

  useEffect(() => {
    if (!walk) return;
    if (!isRoom(walk.room, activeLayout)) {
      clearWalkTimers();
      setWalk(null);
    }
  }, [activeLayout, clearWalkTimers, walk]);

  // If smoke starts while practising, walking, learning buzzes, or asking a question, stop immediately so the real alert takes over.
  useEffect(() => {
    if (view?.alarm) {
      if (practising) {
        setPractising(false);
        setPracticeIdx(0);
      }
      if (buzzLearning) {
        setBuzzLearning(false);
        setLessonPlaying(false);
      }
      if (walk) {
        clearWalkTimers();
        setWalk(null);
        setWalkStepsShown(null);
      }
      stopAskRef.current?.(true);
      setQa(null);
      setAskError(null);
    }
  }, [view?.alarm, practising, buzzLearning, walk, clearWalkTimers]);

  // Periodic exit beacon chime during Sound Walk
  useEffect(() => {
    if (!walk || view?.alarm || (walk.foundA && walk.foundB)) return;
    const interval = window.setInterval(() => {
      if ('speechSynthesis' in window && speechSynthesis.speaking) return;
      playExitChime(targetChimePos(walk), 0.18);
    }, 3400);
    return () => window.clearInterval(interval);
  }, [walk, view?.alarm]);

  const handleWalkTurn = useCallback(
    (dir: 'left' | 'right') => {
      if (!walk || view?.alarm) return;
      clearWalkTimers();
      unlockSpatialAudio();
      const next = dir === 'left' ? turnLeft(walk) : turnRight(walk);
      setWalk(next);
      const rel = targetChimePos(next);
      const cue = directionHint(rel, next.target, lang);
      const text = hi
        ? `${dir === 'left' ? 'बाएँ मुड़े।' : 'दाएँ मुड़े।'} ${cue}`
        : `Turned ${dir}. ${cue}`;
      setWalkNote(text);
      playExitChime(rel);
      say(text);
    },
    [clearWalkTimers, hi, lang, say, view?.alarm, walk],
  );

  const handleWalkStep = useCallback(() => {
    if (!walk || view?.alarm) return;
    clearWalkTimers();
    unlockSpatialAudio();
    const res = stepForward(walk);
    setWalk(res.state);
    const cue = walkCueText(res, lang);
    setWalkNote(cue);

    if (res.event === 'wall') {
      playWallThud();
      say(cue);
      return;
    }

    playFootstep(res.state.steps);
    if (res.passedDoor) {
      window.setTimeout(() => playDoorTick(res.passedDoor!.relPos), 75);
    }

    if (res.event === 'wrong_stairs') {
      window.setTimeout(() => playWallThud(), 110);
      say(cue);
      return;
    }

    if (res.event === 'reached_target') {
      playExitChime({ x: 0, z: -1.1 }, 0.28);
      say(cue);
      walkResetTimer.current = window.setTimeout(() => {
        if (alarmRef.current) return;
        const nextB = resetForNextExit(res.state);
        setWalk(nextB);
        const relB = targetChimePos(nextB);
        const backMsg = hi
          ? `वापस कमरा ${nextB.room} के दरवाज़े पर। अब सीढ़ी B खोजें। ${directionHint(relB, 'B', lang)}`
          : `Back at room ${nextB.room} door. Now find stairs B. ${directionHint(relB, 'B', lang)}`;
        setWalkNote(backMsg);
        playExitChime(relB);
        say(backMsg);
      }, 1500);
      return;
    }

    if (res.event === 'completed') {
      playExitChime({ x: 0, z: -1.1 }, 0.3);
      say(cue);
      void markPractisedOnServer();
      return;
    }

    say(cue);
    walkChimeTimer.current = window.setTimeout(() => {
      if (alarmRef.current) return;
      if ('speechSynthesis' in window && speechSynthesis.speaking) return;
      playExitChime(targetChimePos(res.state), 0.2);
    }, 320);
  }, [clearWalkTimers, hi, lang, markPractisedOnServer, say, view?.alarm, walk]);

  const tellWalkSteps = useCallback(() => {
    if (!walk || view?.alarm) return;
    const [toA, toB] = exitsFor(walk.room, walk.layout);
    const targetRoute = walk.target === 'A' ? toA : toB;
    const steps = routeSteps(targetRoute, lang);
    setWalkStepsShown(steps);
    const header = hi
      ? `सीढ़ी ${walk.target} का रास्ता:`
      : `Steps to stairs ${walk.target}:`;
    say(`${header} ${steps.join(hi ? '। ' : '. ')}`);
  }, [hi, lang, say, view?.alarm, walk]);

  useEffect(() => {
    if (!walk || view?.alarm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleWalkTurn('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleWalkTurn('right');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleWalkStep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleWalkStep, handleWalkTurn, view?.alarm, walk]);

  // Real alarm loop: speech + HRTF chime for 'hear', vibration pattern loop for 'feel', visual wake frame for 'see'
  useEffect(() => {
    if (!words || !route || !info) {
      spoken.current = null;
      routeChangedRef.current = false;
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      navigator.vibrate?.(0);
      return;
    }
    const prevKey = spoken.current;
    const prevHazard = prevKey ? prevKey.split('|')[0] : null;
    const prevPhase = prevKey ? prevKey.split('|')[1] : null;
    const changed = prevKey !== null && prevKey !== words && prevHazard === hazard && prevPhase === info.phase;
    routeChangedRef.current = changed;
    if (!prevKey) alarmAt.current = Date.now();
    spoken.current = words;

    const feelOpts: FeelOptions = {
      hazard,
      quakeHold: info.phase === 'quake_hold',
      tsunamiPlan: view?.tsunamiPlan ?? null,
    };

    const currentInfo = describeHazard({
      hazard,
      route,
      lang,
      changed,
      noStairs: activeNoStairs,
      tsunamiPlan: view?.tsunamiPlan ?? null,
      elapsedMs,
    });

    let speakTimer: number | null = null;
    let chimeInterval: number | null = null;
    let cancelled = false;

    const stopChimes = () => {
      if (chimeInterval !== null) {
        window.clearInterval(chimeInterval);
        chimeInterval = null;
      }
    };

    // Deafblind 'feel' mode: exact tactile vibration pattern loop
    if (activeMode === 'feel') {
      const firstPattern = feelPattern(route, changed, feelOpts);
      const repeatPattern = feelPattern(route, false, feelOpts);
      const firstCycle = feelCycleMs(route, changed, feelOpts);
      const repeatCycle = feelCycleMs(route, false, feelOpts);

      navigator.vibrate?.(firstPattern);
      let loopTimer: number | null = null;
      const startTimer = window.setTimeout(() => {
        if (cancelled) return;
        navigator.vibrate?.(repeatPattern);
        loopTimer = window.setInterval(() => {
          if (!cancelled) navigator.vibrate?.(repeatPattern);
        }, repeatCycle);
      }, firstCycle);

      return () => {
        cancelled = true;
        window.clearTimeout(startTimer);
        if (loopTimer !== null) window.clearInterval(loopTimer);
        navigator.vibrate?.(0);
      };
    }

    const startDirectionalChimes = () => {
      if (cancelled || activeMode !== 'hear' || route.kind !== 'go' || currentInfo.phase === 'quake_hold') return;
      stopChimes();
      const side = route.side;
      const fireChimeIfQuiet = () => {
        if (cancelled || spoken.current !== words) return;
        if ('speechSynthesis' in window && speechSynthesis.speaking) return;
        playFireExitChime(side);
      };
      window.setTimeout(fireChimeIfQuiet, 350);
      chimeInterval = window.setInterval(fireChimeIfQuiet, 2800);
    };

    const alert = (first: boolean) => {
      stopChimes();
      navigator.vibrate?.(changed && first ? [900, 200, 900] : [400, 150, 400, 150, 400]);
      if (!changed || !first) wakeTone();
      if (activeMode === 'hear') {
        if (speakTimer !== null) window.clearTimeout(speakTimer);
        speakTimer = window.setTimeout(() => {
          if (cancelled || spoken.current !== words) return;
          const h = helperRef.current;
          const helpLine = h ? (lang === 'hi' ? ` ${h} आपकी मदद के लिए आ रहे हैं।` : ` ${h} is coming to help you.`) : '';
          const freshSpoken = first
            ? currentInfo.spoken
            : describeHazard({
                hazard,
                route,
                lang,
                changed: false,
                noStairs: activeNoStairs,
                tsunamiPlan: view?.tsunamiPlan ?? null,
                elapsedMs: info.phase === 'quake_hold' ? 0 : elapsedMs,
              }).spoken;
          say(freshSpoken + helpLine, () => {
            startDirectionalChimes();
          });
        }, changed && first ? 0 : 3200);
      }
    };
    alert(true);
    const t = window.setInterval(() => alert(false), activeMode === 'hear' ? 18_000 : 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      if (speakTimer !== null) window.clearTimeout(speakTimer);
      stopChimes();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, activeMode, lang]);

  useEffect(() => {
    if (!helper || !danger) return;
    navigator.vibrate?.([120, 100, 120]);
    if (activeMode === 'hear' && Date.now() - alarmAt.current > 500) {
      say(lang === 'hi' ? `${helper} आपकी मदद के लिए आ रहे हैं।` : `${helper} is coming to help you.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [helper, danger]);

  const clearedAt = view?.clearedAt ?? null;
  useEffect(() => {
    if (clearedAt && Date.now() - clearedAt < 10_000 && activeMode === 'hear') {
      say(lang === 'hi' ? 'अब सब ठीक है।' : 'All clear. The hotel says the danger is over.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearedAt]);

  const practiceSteps = token && isRoom(activeRoom, activeLayout) ? buildPracticeSteps(activeRoom, lang, activeLayout) : [];
  const currentStep = practising ? practiceSteps[practiceIdx] ?? null : null;

  useEffect(() => {
    if (!practising || view?.alarm || !currentStep) return;
    if (activeMode === 'hear') say(currentStep.spoken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practising, practiceIdx, repeatTick, activeMode, lang, view?.alarm]);

  const startPractice = () => {
    setError(null);
    setBuzzLearning(false);
    unlockSound();
    setPracticeIdx(0);
    setRepeatTick((n) => n + 1);
    setPractising(true);
  };

  const nextPracticeStep = async () => {
    if (practiceIdx + 1 < practiceSteps.length) {
      setPracticeIdx((i) => i + 1);
      return;
    }
    setPractising(false);
    setPracticeIdx(0);
    if (activeMode === 'hear') {
      say(hi ? 'अभ्यास पूरा हुआ। आपने दोनों रास्ते सीख लिए हैं।' : 'Done. You have learned both exits.');
    }
    await markPractisedOnServer();
  };

  const repeatPracticeStep = () => setRepeatTick((n) => n + 1);

  const stopPractice = () => {
    setPractising(false);
    setPracticeIdx(0);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  };

  const stopSoundWalk = () => {
    clearWalkTimers();
    setWalk(null);
    setWalkStepsShown(null);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  };

  const playLesson = (lesson: FeelLesson) => {
    setActiveLesson(lesson);
    setLessonPlaying(true);
    navigator.vibrate?.(lesson.pattern);
  };

  const sendHelp = async (reason: HelpReason) => {
    if (!token) return;
    setHelpError(null);
    setHelpSending(true);
    try {
      const r = await fetch(`/api/hotel/${code}/help`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, reason }),
      });
      const b = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(b.error ?? 'Could not send help request.');
      setHelpOpen(false);
    } catch (e) {
      setHelpError(e instanceof Error ? e.message : 'Could not send help request.');
    } finally {
      setHelpSending(false);
    }
  };

  const cancelHelp = async () => {
    if (!token) return;
    setHelpError(null);
    try {
      const r = await fetch(`/api/hotel/${code}/help/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const b = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(b.error ?? 'Could not cancel.');
    } catch (e) {
      setHelpError(e instanceof Error ? e.message : 'Could not cancel.');
    }
  };

  const askQuestion = async () => {
    if (asking) return;
    if (recording) {
      stopAskRef.current?.(false);
      return;
    }
    if (view?.alarm || !token) return;
    setAskError(null);
    setQa(null);
    unlockSound();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const msg = hi ? 'इस फ़ोन पर माइक्रोफ़ोन रिकॉर्डिंग उपलब्ध नहीं है।' : 'Microphone recording is not available on this device.';
      setAskError(msg);
      say(msg);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      let cancelled = false;
      const cleanup = () => {
        window.clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        stopAskRef.current = null;
        setRecording(false);
      };
      const timer = window.setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, MAX_ASK_MS);

      stopAskRef.current = (cancel = false) => {
        cancelled = cancel;
        if (rec.state === 'recording') rec.stop();
        else cleanup();
      };

      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onerror = () => {
        cleanup();
        const msg = hi ? 'रिकॉर्डिंग नहीं हो सकी। फिर कोशिश करें।' : 'Recording failed. Try again.';
        setAskError(msg);
        say(msg);
      };
      rec.onstop = async () => {
        const type = rec.mimeType || mimeType || 'audio/webm';
        cleanup();
        if (cancelled) return;
        const clip = new Blob(parts, { type });
        if (clip.size === 0) {
          const msg = hi ? 'कोई आवाज़ रिकॉर्ड नहीं हुई। फिर कोशिश करें।' : 'No audio was recorded. Try again.';
          setAskError(msg);
          say(msg);
          return;
        }
        setAsking(true);
        try {
          const audioBase64 = await blobToBase64(clip);
          const r = await fetch(`/api/hotel/${code}/ask`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, audioBase64, mimeType: type, lang }),
          });
          const b = (await r.json()) as { heard?: string; answer?: string; error?: string };
          if (alarmRef.current) return;
          if (!r.ok || !b.answer) throw new Error(b.error ?? 'Could not answer right now.');
          setQa({ heard: b.heard ?? '', answer: b.answer });
          say(b.answer);
        } catch (err) {
          if (alarmRef.current) return;
          const msg = err instanceof Error ? err.message : 'Could not answer right now.';
          setAskError(msg);
          say(msg);
        } finally {
          setAsking(false);
        }
      };
      setRecording(true);
      rec.start();
    } catch {
      const msg = hi ? 'माइक्रोफ़ोन शुरू नहीं हो सका।' : 'Could not open the microphone.';
      setAskError(msg);
      say(msg);
    }
  };

  const blocked = async () => {
    try {
      const r = await fetch(`/api/hotel/${code}/blocked`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!r.ok) throw new Error();
    } catch {
      setError(hi ? 'होटल तक सूचना नहीं पहुँची। वापस मुड़ें।' : 'The hotel was not told. Turn back.');
    }
  };

  const safe = async () => {
    try {
      const r = await fetch(`/api/hotel/${code}/safe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!r.ok) throw new Error();
    } catch {
      setError(hi ? 'होटल तक सूचना नहीं पहुँची। फिर कोशिश करें या स्टाफ को बताएँ।' : 'The hotel was not told. Try again, or tell staff.');
    }
  };

  const checkSiren = async () => {
    if (!token) return;
    setError(null);
    setSirenChecking(true);
    try {
      const r = await fetch(`/api/hotel/${code}/siren-check?token=${encodeURIComponent(token)}`);
      const b = (await r.json()) as {
        ok: boolean;
        sampleLabel?: string;
        headline: string;
        detail: string;
        items: { id: string; title: string; publishedAt: number; link: string }[];
        error?: string;
      };
      if (!r.ok) throw new Error(b.error ?? 'Could not check the official feed.');
      setSirenResult(b);
      if (activeMode === 'hear') {
        say(`${b.headline} ${b.detail}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check the official feed.');
    } finally {
      setSirenChecking(false);
    }
  };

  // --- LIVE ALERT SCREEN: Fits cleanly on 390 x 700 and inside the drill iframe without cutting off main button ---
  if (danger && route && info) {
    const stay = info.phase === 'stay';
    const isQuakeHold = info.phase === 'quake_hold';
    const feelOpts: FeelOptions = {
      hazard,
      quakeHold: isQuakeHold,
      tsunamiPlan: view?.tsunamiPlan ?? null,
    };
    const segs = activeMode === 'feel' ? feelSegments(route, routeChangedRef.current, feelOpts) : null;
    const alertBg =
      hazard === 'tsunami' ? '#0C4A6E' : isQuakeHold ? '#78350F' : '#8E1F19';
    return (
      <div
        className="on-signal flex min-h-screen flex-col justify-between gap-3 p-4 text-white sm:gap-5 sm:p-6"
        style={{ background: alertBg }}
      >
        {activeMode === 'see' && <div aria-hidden="true" className="wake-frame pointer-events-none fixed inset-0" />}
        <div className="space-y-3" aria-live={activeMode === 'hear' ? 'off' : 'assertive'}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold sm:text-base">
            <span>{hi ? 'कमरा' : 'Room'} {view?.room}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {isQuakeHold && (
                <span className="rounded bg-black/30 px-2 py-0.5 text-xs font-bold tabular-nums">
                  {hi ? `रुकें: ${info.holdSecondsLeft} सेकंड` : `Hold: ${info.holdSecondsLeft} s`}
                </span>
              )}
              {activeNoStairs && (
                <span className="rounded bg-white/20 px-2 py-0.5 text-xs font-bold">Cannot use stairs</span>
              )}
            </div>
          </div>
          <h1 className="font-display text-4xl font-extrabold leading-none sm:text-5xl">
            {info.heading}
          </h1>
          <ol className="space-y-1.5 sm:space-y-2.5">
            {info.steps.map((s, i) => (
              <li key={s} className="flex gap-2.5 text-xl font-bold leading-snug sm:text-2xl">
                <span aria-hidden="true">{i + 1}</span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
          <p className="text-sm font-medium sm:text-base">{info.banner}</p>
          {activeMode === 'feel' && segs && (
            <div className="space-y-1.5">
              <BuzzBars segments={segs} active onAlertBg />
              <p className="text-xs font-semibold text-white/90">
                {feelSummary(route, routeChangedRef.current, feelOpts)}
              </p>
            </div>
          )}
          {helper && (
            <p className="rounded-xl bg-white/15 px-3.5 py-2.5 text-lg font-bold sm:text-xl">
              {hi ? `${helper} मदद के लिए आ रहे हैं` : `${helper} is coming to help you`}
            </p>
          )}
        </div>

        <div className="space-y-2">
          {!live && (
            <p role="alert" className="text-sm font-bold">
              {hi ? 'कनेक्शन टूट गया है। यह जानकारी पुरानी हो सकती है।' : 'Connection lost. This may be out of date.'}
            </p>
          )}
          {error && <p role="alert" className="text-sm font-bold">{error}</p>}
          <button
            ref={safeBtnRef}
            type="button"
            onClick={() => void safe()}
            className="min-h-16 w-full cursor-pointer rounded-2xl bg-white text-2xl font-bold text-slate-950 sm:min-h-20 sm:text-3xl"
          >
            {hi ? 'मैं सुरक्षित हूँ' : 'I am safe'}
          </button>
          <div className={`grid gap-2 ${!stay && !isQuakeHold ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {!stay && !isQuakeHold && (
              <button
                type="button"
                onClick={() => void blocked()}
                className="min-h-12 cursor-pointer rounded-full border-2 border-white px-3 text-sm font-bold sm:text-base"
              >
                {hi ? 'रास्ते में धुआँ है' : 'Smoke on my way'}
              </button>
            )}
            <a
              href="tel:112"
              className="flex min-h-12 items-center justify-center rounded-full border-2 border-white px-3 text-sm font-bold sm:text-base"
            >
              {hi ? '112 पर कॉल करें' : 'Call 112'}
            </a>
          </div>
        </div>
      </div>
    );
  }

  const walkTargetRoute = walk && isRoom(walk.room, walk.layout)
    ? exitsFor(walk.room, walk.layout)[walk.target === 'A' ? 0 : 1]
    : null;

  return (
    <Shell>
      {!token ? (
        <section className="space-y-5">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold sm:text-4xl">
              {hi ? 'बाहर निकलने का रास्ता आप तक कैसे पहुँचे?' : 'How should the way out reach you?'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {hi ? 'अपना कमरा चुनें और अलर्ट का तरीका चुनें।' : 'Pick your room and how alerts should reach you.'}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-semibold">
              {hi ? 'कमरा' : 'Room'}
              <select
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-400 bg-card px-3.5 py-3 text-lg"
              >
                <option value="">{hi ? 'चुनें' : 'Choose'}</option>
                {availableRooms.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="block font-semibold">
              {hi ? 'भाषा' : 'Language'}
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as Lang)}
                className="mt-1 w-full rounded-lg border border-slate-400 bg-card px-3.5 py-3 text-lg"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
              </select>
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-card px-4 py-3.5 text-base font-semibold">
            <input
              type="checkbox"
              checked={noStairs}
              onChange={(e) => setNoStairs(e.target.checked)}
              className="h-5 w-5 accent-brand-500"
            />
            <span>{hi ? 'मैं सीढ़ियों का उपयोग नहीं कर सकता/सकती' : 'I cannot use stairs'}</span>
          </label>

          <div className="space-y-2.5">
            <Button className="min-h-16 w-full text-xl" disabled={!room} onClick={() => void join('hear')}>
              {hi ? 'बोलकर बताएँ' : 'Speak it'}
            </Button>
            <Button tone="quiet" className="min-h-16 w-full text-xl" disabled={!room} onClick={() => void join('see')}>
              {hi ? 'स्क्रीन पर दिखाएँ' : 'Show it'}
            </Button>
            <Button
              tone="quiet"
              className="min-h-16 w-full text-xl"
              disabled={!room || !canVibrate}
              onClick={() => void join('feel')}
            >
              {hi ? 'वाइब्रेशन से बताएँ' : 'Vibrate it'}
            </Button>
            {!canVibrate && (
              <p role="status" className="rounded-lg border border-amber-500/50 bg-amber-950/30 px-3.5 py-2.5 text-sm font-medium text-amber-200">
                This phone&apos;s browser cannot vibrate. Choose Speak it or Show it instead.
              </p>
            )}
          </div>

          {error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{error}</p>}
        </section>
      ) : walk ? (
        <section aria-label={hi ? 'आवाज़ से रास्ता चलें' : 'Walk it by sound'} className="space-y-5">
          {startWalk && (
            <p className="text-sm">
              <a href="/" className="underline hover:text-white">
                {hi ? 'होम पर वापस जाएँ' : 'Back to home'}
              </a>
            </p>
          )}
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              {hi
                ? `कमरा ${walk.room} · ${walk.foundA && walk.foundB ? 'दोनों सीढ़ियाँ मिल गईं' : `सीढ़ी ${walk.target} खोजें (${walk.target === 'A' ? '1 / 2' : '2 / 2'})`}`
                : `Room ${walk.room} · ${walk.foundA && walk.foundB ? 'Both exits found' : `Find stairs ${walk.target} (${walk.target === 'A' ? '1 of 2' : '2 of 2'})`}`}
            </p>
            <h1 className="font-display text-3xl font-bold">{hi ? 'आवाज़ से रास्ता चलें' : 'Walk it by sound'}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {hi
                ? 'बाएँ और दाएँ आवाज़ के लिए ईयरफ़ोन लगाएँ। यह आपकी असली जगह ट्रैक नहीं करता।'
                : 'Use earphones for left and right. This does not track where you are.'}
            </p>
          </div>

          <LazyTwin
            layout={walk.layout}
            smoke={[]}
            route={walkTargetRoute}
            selectedRoom={walk.room}
            walker={walkerCoords(walk)}
            className="h-52 border border-line sm:h-64"
          />

          <p role="status" aria-live="polite" className="min-h-12 rounded-xl border border-line bg-card px-4 py-3 text-lg font-semibold">
            {walkNote || (hi ? 'शुरू करने के लिए नीचे के बटन या तीर कुंजी दबाएँ।' : 'Use the buttons below or arrow keys to walk.')}
          </p>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <button
              type="button"
              className="min-h-20 cursor-pointer rounded-2xl border border-line bg-card px-2 py-3 text-center text-base font-semibold leading-snug hover:border-slate-400 sm:px-3 sm:text-lg"
              aria-label="Turn left"
              onClick={() => handleWalkTurn('left')}
            >
              {hi ? 'बाएँ मुड़ें' : 'Turn left'}
            </button>
            <button
              type="button"
              className="min-h-20 cursor-pointer rounded-2xl bg-brand-500 px-2 py-3 text-center text-base font-semibold leading-snug text-white hover:bg-brand-600 sm:px-3 sm:text-lg"
              aria-label="Step forward"
              onClick={handleWalkStep}
            >
              {hi ? 'कदम आगे' : 'Step forward'}
            </button>
            <button
              type="button"
              className="min-h-20 cursor-pointer rounded-2xl border border-line bg-card px-2 py-3 text-center text-base font-semibold leading-snug hover:border-slate-400 sm:px-3 sm:text-lg"
              aria-label="Turn right"
              onClick={() => handleWalkTurn('right')}
            >
              {hi ? 'दाएँ मुड़ें' : 'Turn right'}
            </button>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            {hi
              ? 'कीबोर्ड: बायाँ तीर = बाएँ मुड़ें, ऊपर का तीर = कदम आगे, दायाँ तीर = दाएँ मुड़ें।'
              : 'Keyboard: Left arrow to turn left, Up arrow to step forward, Right arrow to turn right.'}
          </p>

          <div className="flex flex-wrap gap-3">
            <Button tone="quiet" className="min-h-14 flex-1 text-base" onClick={tellWalkSteps}>
              {hi ? 'रास्ते के कदम बताएँ' : 'Tell me the steps'}
            </Button>
            <Button tone="quiet" className="min-h-14 px-6 text-base" onClick={stopSoundWalk}>
              {hi ? 'बंद करें' : 'Done'}
            </Button>
          </div>

          {walkStepsShown && (
            <ol aria-live="polite" className="list-inside list-decimal space-y-1.5 rounded-xl border border-line bg-card p-4 text-base font-medium">
              {walkStepsShown.map((s) => <li key={s}>{s}</li>)}
            </ol>
          )}
          {practised && walk.foundA && walk.foundB && (
            <div className="space-y-3 rounded-xl border border-brand-500/50 bg-card p-4">
              <p role="status" className="text-base font-semibold text-brand-700 dark:text-brand-300">
                {hi ? 'आपने दोनों सीढ़ियाँ चलकर सीख ली हैं।' : 'You walked both exits. The desk sees you know both exits.'}
              </p>
              <Button tone="quiet" className="min-h-12 text-sm" onClick={startSoundWalk}>
                {hi ? 'फिर से चलें' : 'Walk again'}
              </Button>
            </div>
          )}
        </section>
      ) : buzzLearning ? (
        <section aria-label="Learn the buzzes" className="space-y-5">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold">Learn the buzzes</h1>
            <p className="text-base text-slate-600 dark:text-slate-300">
              Press each button to feel its buzz pattern and read its meaning in large text or on a braille display.
            </p>
            {!canVibrate && (
              <p role="status" className="text-sm font-semibold text-amber-300">
                This phone&apos;s browser cannot vibrate. You can still watch the bars and read each pattern below.
              </p>
            )}
          </div>

          <div aria-live="polite" className="space-y-3 rounded-xl border border-line bg-card p-5">
            <p className="text-sm font-semibold text-slate-400">{activeLesson.buzzWords}</p>
            <h2 className="font-display text-3xl font-bold">{activeLesson.title}</h2>
            <p className="text-xl font-medium">{activeLesson.meaning}</p>
            <BuzzBars segments={activeLesson.segments} active={lessonPlaying} />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {FEEL_LESSONS.map((lesson) => (
              <button
                key={lesson.id}
                type="button"
                onClick={() => playLesson(lesson)}
                className={`min-h-16 cursor-pointer rounded-xl border px-4 py-3 text-left transition ${
                  activeLesson.id === lesson.id
                    ? 'border-brand-400 bg-brand-500/15'
                    : 'border-line bg-card hover:border-slate-400'
                }`}
              >
                <span className="block text-lg font-bold">{lesson.title}</span>
                <span className="block text-sm text-slate-400">{lesson.buzzWords}</span>
              </button>
            ))}
          </div>

          <Button
            tone="quiet"
            className="min-h-14 w-full text-lg"
            onClick={() => {
              navigator.vibrate?.(0);
              setLessonPlaying(false);
              setBuzzLearning(false);
            }}
          >
            Done
          </Button>
        </section>
      ) : practising && currentStep ? (
        <section aria-label={hi ? 'बाहर निकलने का रास्ता सीखें' : 'Learn my way out'} className="space-y-6">
          <p className="text-lg font-semibold text-slate-600 dark:text-slate-300">
            {hi
              ? `कमरा ${activeRoom} · रास्ता ${currentStep.exitNum} / 2: सीढ़ी ${currentStep.exit}`
              : `Room ${activeRoom} · Exit ${currentStep.exitNum} of 2: stairs ${currentStep.exit}`}
          </p>
          <div aria-live={activeMode === 'hear' ? 'off' : 'polite'} className="space-y-4 rounded-xl border border-line bg-card p-6">
            <p className="text-base font-semibold text-slate-600 dark:text-slate-300">
              {hi
                ? currentStep.exit === 'A'
                  ? 'अगर सीढ़ी B बंद हो'
                  : 'अगर सीढ़ी A बंद हो'
                : currentStep.exit === 'A'
                  ? 'If stairs B is blocked'
                  : 'If stairs A is blocked'}
            </p>
            <p className="text-base font-semibold">
              {hi
                ? `कदम ${currentStep.stepNum} / ${currentStep.stepTotal}`
                : `Step ${currentStep.stepNum} of ${currentStep.stepTotal}`}
            </p>
            <h1 className="font-display text-4xl font-bold leading-tight">{currentStep.text}</h1>
          </div>
          <Button className="min-h-16 w-full text-xl" onClick={() => void nextPracticeStep()}>
            {hi ? 'अगला' : 'Next'}
          </Button>
          <div className="flex gap-3">
            <Button tone="quiet" className="min-h-14 flex-1 text-lg" onClick={repeatPracticeStep}>
              {hi ? 'दोहराएँ' : 'Repeat'}
            </Button>
            <Button tone="quiet" className="min-h-14 flex-1 text-lg" onClick={stopPractice}>
              {hi ? 'बंद करें' : 'Stop'}
            </Button>
          </div>
        </section>
      ) : (
        <>
          <h1 aria-live="polite" className="font-display text-4xl font-bold sm:text-5xl">
            {!live
              ? hi ? 'कनेक्शन नहीं है' : 'Not connected'
              : view?.alarm && view.safe
                ? hi ? 'आप सुरक्षित दर्ज हैं' : 'You are marked safe'
                : hi ? 'आप सुरक्षित सूची में हैं' : 'You are covered'}
          </h1>

          {/* Active help request status with 10 s Cancel and always-visible Call 112 */}
          {activeHelp && (
            <section
              aria-live="assertive"
              className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-950/50 p-4 text-white"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-amber-200">Help requested</p>
              <p className="text-xl font-bold">
                {activeHelp.helper
                  ? `${activeHelp.helper} is coming to your room`
                  : 'Hotel desk notified. Staff are being sent to your room.'}
              </p>
              <p className="text-sm text-amber-100">{HELP_REASONS[activeHelp.reason]}</p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {cancelLeft > 0 && (
                  <button
                    type="button"
                    onClick={() => void cancelHelp()}
                    className="min-h-12 flex-1 cursor-pointer rounded-full border-2 border-white bg-transparent px-4 text-base font-bold text-white"
                  >
                    Cancel ({cancelLeft} s)
                  </button>
                )}
                <a
                  href="tel:112"
                  className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-white px-4 text-base font-bold text-slate-950"
                >
                  Call 112
                </a>
              </div>
            </section>
          )}

          {live && clearedAt && !view?.alarm && (
            <p role="status" className="rounded-xl bg-brand-500 p-4 text-lg font-bold text-white">
              {hi ? 'अब सब ठीक है। होटल के अनुसार खतरा टल गया है।' : 'All clear. The hotel says the danger is over.'}
            </p>
          )}

          <p className="text-lg sm:text-xl">
            {hi
              ? `कमरा ${activeRoom}। ${activeMode === 'feel' ? 'अलर्ट वाइब्रेशन से आएँगे।' : activeMode === 'hear' ? 'अलर्ट बोलकर बताए जाएँगे।' : 'अलर्ट स्क्रीन पर दिखेंगे।'}`
              : `Room ${activeRoom}. ${
                  activeMode === 'feel'
                    ? 'Alerts will vibrate.'
                    : activeMode === 'hear'
                      ? 'Alerts will be spoken.'
                      : 'Alerts will be shown.'
                }${activeNoStairs ? ' Cannot use stairs.' : ''}`}
          </p>

          <p className="text-base sm:text-lg">
            {live
              ? hi
                ? 'यह पेज खुला रखें। धुआँ होने पर आपका रास्ता अपने आप आ जाएगा।'
                : 'Leave this page open. If there is smoke, your way out appears by itself.'
              : hi
                ? 'कनेक्शन वापस आने तक होटल के अलर्ट नहीं मिलेंगे।'
                : 'You will not get hotel alerts until the connection returns.'}
          </p>

          {/* Help at any time (works with or without a fire alarm) */}
          {!activeHelp && (
            <div className="space-y-3 rounded-xl border border-line bg-card p-4">
              {!helpOpen ? (
                <button
                  type="button"
                  onClick={() => { setHelpOpen(true); setHelpError(null); }}
                  className="min-h-14 w-full cursor-pointer rounded-full border-2 border-amber-400 bg-amber-950/40 px-5 text-lg font-bold text-amber-100 hover:bg-amber-900/50"
                >
                  {hi ? 'मुझे अभी मदद चाहिए' : 'I need help now'}
                </button>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-bold">What kind of help do you need?</h2>
                    <button
                      type="button"
                      onClick={() => setHelpOpen(false)}
                      className="cursor-pointer text-sm underline text-slate-300"
                    >
                      Close
                    </button>
                  </div>
                  {(['fell_or_ill', 'unsafe', 'other'] as HelpReason[]).map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      disabled={helpSending}
                      onClick={() => void sendHelp(reason)}
                      className="min-h-14 w-full cursor-pointer rounded-xl border border-amber-400/70 bg-amber-950/50 px-4 text-left text-lg font-bold text-white hover:bg-amber-900/60 disabled:opacity-50"
                    >
                      {HELP_REASONS[reason]}
                    </button>
                  ))}
                  <a
                    href="tel:112"
                    className="flex min-h-12 w-full items-center justify-center rounded-full border border-slate-400 text-base font-bold"
                  >
                    Call 112
                  </a>
                </div>
              )}
              {helpError && <p role="alert" className="text-sm font-semibold text-red-300">{helpError}</p>}
            </div>
          )}

          {!view?.alarm && (
            <div className="space-y-3">
              {activeMode === 'feel' ? (
                <Button className="min-h-16 w-full text-xl" onClick={() => setBuzzLearning(true)}>
                  Learn the buzzes
                </Button>
              ) : (
                <Button className="min-h-16 w-full text-xl" onClick={startSoundWalk}>
                  {hi ? 'आवाज़ से रास्ता चलें' : 'Walk it by sound'}
                </Button>
              )}
              <Button tone="quiet" className="min-h-16 w-full text-xl" onClick={startPractice}>
                {hi ? 'बाहर निकलने का रास्ता सीखें' : 'Learn my way out'}
              </Button>
              {activeMode !== 'feel' && (
                <Button tone="quiet" className="min-h-14 w-full text-lg" onClick={() => setBuzzLearning(true)}>
                  Learn the buzzes
                </Button>
              )}
              {practised && (
                <p role="status" className="text-lg font-semibold text-brand-700 dark:text-brand-300">
                  {hi ? 'आपने दोनों रास्ते सीख लिए हैं।' : 'You learned both exits.'}
                </p>
              )}
              <Button
                tone="quiet"
                className="min-h-16 w-full text-xl"
                disabled={asking}
                aria-pressed={recording}
                aria-describedby="ask-note"
                onClick={() => void askQuestion()}
              >
                {recording
                  ? hi ? 'सुन रहा हूँ… भेजने के लिए दबाएँ' : 'Listening... tap to send'
                  : asking
                    ? hi ? 'सोच रहा हूँ...' : 'Thinking...'
                    : hi ? 'सवाल पूछें' : 'Ask a question'}
              </Button>
              <p id="ask-note" className="text-sm text-slate-600 dark:text-slate-300">
                {hi
                  ? 'अधिकतम 6 सेकंड बोलें। आवाज़ केवल जवाब देने के लिए भेजी जाती है, सेव नहीं होती।'
                  : 'Speak for up to 6 seconds about your exits. Audio is sent to Google Gemini to answer and is not stored.'}
              </p>
              {recording && (
                <p role="status" className="text-lg font-semibold text-brand-700 dark:text-brand-300">
                  {hi ? 'माइक्रोफ़ोन चालू है। अपना सवाल बोलें।' : 'Microphone on. Ask your question now.'}
                </p>
              )}
              {qa && (
                <section aria-label={hi ? 'सवाल और जवाब' : 'Question and answer'} aria-live="polite" className="space-y-2 rounded-xl border border-line bg-card p-5">
                  {qa.heard && (
                    <p className="text-base text-slate-600 dark:text-slate-300">
                      <b>{hi ? 'सुना गया:' : 'Heard:'}</b> {qa.heard}
                    </p>
                  )}
                  <p className="text-xl font-bold">{qa.answer}</p>
                </section>
              )}
              {askError && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{askError}</p>}

              <div className="space-y-2 border-t border-line pt-3">
                <Button
                  tone="quiet"
                  className="min-h-14 w-full text-lg"
                  disabled={sirenChecking}
                  onClick={() => void checkSiren()}
                >
                  {sirenChecking
                    ? hi ? 'सरकारी फ़ीड जाँच रहे हैं...' : 'Checking official feed...'
                    : hi ? 'क्या यह सायरन असली है?' : 'Is this siren real?'}
                </Button>
                {sirenResult && (
                  <section aria-live="polite" className="space-y-2 rounded-xl border border-line bg-card p-4 text-sm">
                    {sirenResult.sampleLabel && (
                      <p className="text-xs font-bold text-amber-300">{sirenResult.sampleLabel}</p>
                    )}
                    <p className="text-base font-bold">{sirenResult.headline}</p>
                    <p className="text-slate-300">{sirenResult.detail}</p>
                    {sirenResult.items.length > 0 && (
                      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-300">
                        {sirenResult.items.map((item) => (
                          <li key={item.id}>
                            {item.title}{' '}
                            <a href={item.link} target="_blank" rel="noreferrer" className="underline">
                              sachet.ndma.gov.in
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </div>
            </div>
          )}
          {error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{error}</p>}
        </>
      )}
    </Shell>
  );
}
