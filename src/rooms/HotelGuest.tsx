import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LAYOUT,
  exitsFor,
  isRoom,
  layoutRooms,
  routeSteps,
  spokenRoute,
  type GuestView,
  type Lang,
  type Layout,
  type Route,
} from '../shared/building';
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

export function HotelGuest({
  code,
  room: preset,
  auto,
  startWalk = false,
}: {
  code: string;
  room: string | null;
  auto: 'see' | 'hear' | null;
  startWalk?: boolean;
}) {
  const [layout, setLayout] = useState<Layout>(DEFAULT_LAYOUT);
  const [room, setRoom] = useState(preset && isRoom(preset, DEFAULT_LAYOUT) ? preset : '');
  const [token, setToken] = useState<string | null>(null);
  const [mode, setMode] = useState<'see' | 'hear'>('hear');
  const [lang, setLang] = useState<Lang>('en');
  const [view, setView] = useState<GuestView | null>(null);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [practising, setPractising] = useState(false);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [repeatTick, setRepeatTick] = useState(0);
  const [practised, setPractised] = useState(false);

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

  const spoken = useRef<string | null>(null);
  const alarmAt = useRef(0);
  const helperRef = useRef<string | null>(null);
  const alarmRef = useRef(false);

  const hi = lang === 'hi';
  const activeLayout = view?.layout ?? layout;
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

  const join = async (m: 'see' | 'hear') => {
    setError(null);
    // Sound and speech are allowed only after a tap, so this also unlocks them for the alert.
    unlockSound();
    unlockSpatialAudio();
    if (m === 'hear' && !startWalk) say(lang === 'hi' ? 'आप सुरक्षा सूची में हैं।' : 'You are covered.');
    try {
      const r = await fetch(`/api/hotel/${code}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ room, mode: m }) });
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
    if (!auto || !room || joined.current) return;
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
    es.onmessage = (e) => { alive(); setView(JSON.parse(e.data) as GuestView); };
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
  const danger = !!view?.alarm && !view.safe && !!route;
  const words = danger && route ? route.steps.join('|') : null;
  const helper = view?.helper ?? null;
  helperRef.current = helper;
  alarmRef.current = !!view?.alarm;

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
    if (!isRoom(room, activeLayout) || view?.alarm) return;
    setError(null);
    setPractising(false);
    setWalkStepsShown(null);
    clearWalkTimers();
    unlockSound();
    unlockSpatialAudio();
    const w = createWalk(room, activeLayout, 'A');
    setWalk(w);
    const rel = targetChimePos(w);
    const intro = hi
      ? `कमरा ${room} के दरवाज़े पर। ${directionHint(rel, 'A', lang)}`
      : `At room ${room} door, facing the corridor. ${directionHint(rel, 'A', lang)}`;
    setWalkNote(intro);
    playExitChime(rel);
    say(intro);
  }, [activeLayout, clearWalkTimers, hi, lang, room, say, view?.alarm]);

  // Open straight into Sound Walk when launched from Home screen's "Walk it by sound"
  useEffect(() => {
    if (!startWalk || !token || autoWalkOpened.current || view?.alarm || !isRoom(room, activeLayout)) return;
    autoWalkOpened.current = true;
    const w = createWalk(room, activeLayout, 'A');
    setWalk(w);
    const rel = targetChimePos(w);
    setWalkNote(
      hi
        ? `कमरा ${room} के दरवाज़े पर। ${directionHint(rel, 'A', lang)}`
        : `At room ${room} door, facing the corridor. ${directionHint(rel, 'A', lang)}`,
    );
  }, [activeLayout, hi, lang, room, startWalk, token, view?.alarm]);

  // Keep walk layout in sync if hotel floor changes while walking
  useEffect(() => {
    if (!walk) return;
    if (!isRoom(walk.room, activeLayout)) {
      clearWalkTimers();
      setWalk(null);
    }
  }, [activeLayout, clearWalkTimers, walk]);

  // If smoke starts while practising, walking by sound, or asking a question, stop immediately so the real alert takes over.
  useEffect(() => {
    if (view?.alarm) {
      if (practising) {
        setPractising(false);
        setPracticeIdx(0);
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
  }, [view?.alarm, practising, walk, clearWalkTimers]);

  // Periodic exit beacon chime during Sound Walk (never plays over speech)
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

  // Arrow key controls during Sound Walk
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

  // Real fire alarm loop + directional HRTF exit chime for hear guest (between spoken messages, never over speech)
  useEffect(() => {
    if (!words || !route) {
      spoken.current = null;
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      navigator.vibrate?.(0);
      return;
    }
    const changed = spoken.current !== null && spoken.current !== words;
    if (!changed) alarmAt.current = Date.now();
    spoken.current = words;

    let speakTimer: number | null = null;
    let chimeInterval: number | null = null;
    let cancelled = false;

    const stopChimes = () => {
      if (chimeInterval !== null) {
        window.clearInterval(chimeInterval);
        chimeInterval = null;
      }
    };

    const startDirectionalChimes = () => {
      if (cancelled || mode !== 'hear' || route.kind !== 'go') return;
      stopChimes();
      const side = route.side;
      const fireChimeIfQuiet = () => {
        if (cancelled || spoken.current !== words) return;
        if ('speechSynthesis' in window && speechSynthesis.speaking) return;
        playFireExitChime(side);
      };
      // Play once shortly after speech ends, then gently between spoken repeats
      window.setTimeout(fireChimeIfQuiet, 350);
      chimeInterval = window.setInterval(fireChimeIfQuiet, 2800);
    };

    const alert = (first: boolean) => {
      stopChimes();
      navigator.vibrate?.(changed && first ? [900, 200, 900] : [400, 150, 400, 150, 400]);
      if (!changed || !first) wakeTone();
      // The first alert wakes the guest, then speaks. A changed way is spoken at once.
      if (mode === 'hear') {
        if (speakTimer !== null) window.clearTimeout(speakTimer);
        speakTimer = window.setTimeout(() => {
          if (cancelled || spoken.current !== words) return;
          const h = helperRef.current;
          const helpLine = h ? (lang === 'hi' ? ` ${h} आपकी मदद के लिए आ रहे हैं।` : ` ${h} is coming to help you.`) : '';
          say(spokenRoute(route, changed && first, lang) + helpLine, () => {
            startDirectionalChimes();
          });
        }, changed && first ? 0 : 3200);
      }
    };
    alert(true);
    const t = window.setInterval(() => alert(false), mode === 'hear' ? 18_000 : 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
      if (speakTimer !== null) window.clearTimeout(speakTimer);
      stopChimes();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, mode]);

  useEffect(() => {
    if (!helper || !danger) return;
    navigator.vibrate?.([120, 100, 120]);
    if (mode === 'hear' && Date.now() - alarmAt.current > 500) {
      say(lang === 'hi' ? `${helper} आपकी मदद के लिए आ रहे हैं।` : `${helper} is coming to help you.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [helper, danger]);

  const clearedAt = view?.clearedAt ?? null;
  useEffect(() => {
    if (clearedAt && Date.now() - clearedAt < 10_000 && mode === 'hear') say(lang === 'hi' ? 'अब सब ठीक है।' : 'All clear. The hotel says the danger is over.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearedAt]);

  const practiceSteps = token && isRoom(room, activeLayout) ? buildPracticeSteps(room, lang, activeLayout) : [];
  const currentStep = practising ? practiceSteps[practiceIdx] ?? null : null;

  useEffect(() => {
    if (!practising || view?.alarm || !currentStep) return;
    if (mode === 'hear') say(currentStep.spoken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practising, practiceIdx, repeatTick, mode, lang, view?.alarm]);

  const startPractice = () => {
    setError(null);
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
    if (mode === 'hear') {
      say(hi ? 'अभ्यास पूरा हुआ। आपने दोनों रास्ते सीख लिए हैं।' : 'Done. You have learned both exits.');
    }
    await markPractisedOnServer();
  };

  const repeatPracticeStep = () => {
    setRepeatTick((n) => n + 1);
  };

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

  const askQuestion = async () => {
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

  if (danger && route) {
    const stay = route.kind === 'stay';
    return (
      <div className="on-signal flex min-h-screen flex-col justify-between gap-6 p-7 text-white" style={{ background: '#8E1F19' }}>
        {mode === 'see' && <div aria-hidden="true" className="wake-frame pointer-events-none fixed inset-0" />}
        <p className="text-lg font-semibold">{hi ? 'कमरा' : 'Room'} {view?.room}</p>
        <div className="space-y-6" aria-live={mode === 'hear' ? 'off' : 'assertive'}>
          <h1 className="font-display text-6xl font-extrabold leading-none">{hi ? (stay ? 'अंदर रहें' : 'अभी निकलें') : stay ? 'Stay inside' : 'Leave now'}</h1>
          <ol className="space-y-3">
            {routeSteps(route, lang).map((s, i) => (
              <li key={s} className="flex gap-3 text-3xl font-bold leading-tight"><span aria-hidden="true">{i + 1}</span><span>{s}</span></li>
            ))}
          </ol>
          <p className="text-lg">{hi ? (stay ? 'होटल को पता है कि आप यहाँ हैं।' : 'लिफ़्ट का इस्तेमाल न करें।') : stay ? 'The hotel knows you are here.' : 'Do not use the lift.'}</p>
          {helper && <p className="rounded-2xl bg-white/15 px-5 py-4 text-2xl font-bold">{hi ? `${helper} मदद के लिए आ रहे हैं` : `${helper} is coming to help you`}</p>}
        </div>
        <div className="space-y-3">
          {!live && <p role="alert" className="text-lg font-bold">{hi ? 'कनेक्शन टूट गया है। यह जानकारी पुरानी हो सकती है।' : 'Connection lost. This may be out of date.'}</p>}
          {error && <p role="alert" className="text-lg font-bold">{error}</p>}
          <button type="button" autoFocus onClick={() => void safe()} className="min-h-24 w-full cursor-pointer rounded-3xl bg-white text-3xl font-bold text-slate-950">{hi ? 'मैं सुरक्षित हूँ' : 'I am safe'}</button>
          {!stay && <button type="button" onClick={() => void blocked()} className="min-h-16 w-full cursor-pointer rounded-full border-2 border-white text-xl font-bold">{hi ? 'रास्ते में धुआँ है' : 'Smoke on my way'}</button>}
          <a href="tel:112" className="flex min-h-14 items-center justify-center rounded-full border-2 border-white text-lg font-bold">{hi ? '112 पर कॉल करें' : 'Call 112'}</a>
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
        <>
          <h1 className="font-display text-4xl font-bold">{hi ? 'आपके कमरे के लिए आग के अलर्ट' : 'Fire alerts for your room'}</h1>
          <label className="block font-semibold">{hi ? 'कमरा' : 'Room'}
            <select value={room} onChange={(e) => setRoom(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-400 bg-card px-3.5 py-3 text-lg">
              <option value="">{hi ? 'चुनें' : 'Choose'}</option>
              {availableRooms.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
          <label className="block font-semibold">{hi ? 'भाषा' : 'Language'}
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="mt-1 w-full rounded-lg border border-slate-400 bg-card px-3.5 py-3 text-lg">
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </label>
          <Button className="min-h-16 w-full text-xl" disabled={!room} onClick={() => void join('hear')}>{hi ? 'मुझे बोलकर अलर्ट बताएँ' : 'Speak alerts to me'}</Button>
          <Button tone="quiet" className="min-h-16 w-full text-xl" disabled={!room} onClick={() => void join('see')}>{hi ? 'मुझे स्क्रीन पर अलर्ट दिखाएँ' : 'Show me alerts'}</Button>
          {error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{error}</p>}
        </>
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
      ) : practising && currentStep ? (
        <section aria-label={hi ? 'बाहर निकलने का रास्ता सीखें' : 'Learn my way out'} className="space-y-6">
          <p className="text-lg font-semibold text-slate-600 dark:text-slate-300">
            {hi
              ? `कमरा ${room} · रास्ता ${currentStep.exitNum} / 2: सीढ़ी ${currentStep.exit}`
              : `Room ${room} · Exit ${currentStep.exitNum} of 2: stairs ${currentStep.exit}`}
          </p>
          <div aria-live={mode === 'hear' ? 'off' : 'polite'} className="space-y-4 rounded-xl border border-line bg-card p-6">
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
          <h1 aria-live="polite" className="font-display text-5xl font-bold">
            {!live
              ? hi ? 'कनेक्शन नहीं है' : 'Not connected'
              : view?.alarm && view.safe
                ? hi ? 'आप सुरक्षित दर्ज हैं' : 'You are marked safe'
                : hi ? 'आप सुरक्षित सूची में हैं' : 'You are covered'}
          </h1>
          {live && clearedAt && !view?.alarm && (
            <p role="status" className="rounded-xl bg-brand-500 p-5 text-xl font-bold text-white">
              {hi ? 'अब सब ठीक है। होटल के अनुसार खतरा टल गया है।' : 'All clear. The hotel says the danger is over.'}
            </p>
          )}
          <p className="text-xl">
            {hi
              ? `कमरा ${room}। ${mode === 'hear' ? 'अलर्ट बोलकर बताए जाएँगे।' : 'अलर्ट स्क्रीन पर दिखेंगे।'}`
              : `Room ${room}. ${mode === 'hear' ? 'Alerts will be spoken.' : 'Alerts will be shown.'}`}
          </p>
          <p className="text-lg">
            {live
              ? hi
                ? 'यह पेज खुला रखें। धुआँ होने पर आपका रास्ता अपने आप आ जाएगा।'
                : 'Leave this page open. If there is smoke, your way out appears by itself.'
              : hi
                ? 'कनेक्शन वापस आने तक होटल के अलर्ट नहीं मिलेंगे।'
                : 'You will not get hotel alerts until the connection returns.'}
          </p>
          {!view?.alarm && (
            <div className="space-y-3">
              <Button className="min-h-16 w-full text-xl" onClick={startSoundWalk}>
                {hi ? 'आवाज़ से रास्ता चलें' : 'Walk it by sound'}
              </Button>
              <Button tone="quiet" className="min-h-16 w-full text-xl" onClick={startPractice}>
                {hi ? 'बाहर निकलने का रास्ता सीखें' : 'Learn my way out'}
              </Button>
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
                    ? hi ? 'जवाब देख रहा हूँ…' : 'Checking your question...'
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
            </div>
          )}
          {error && <p role="alert" className="font-medium text-red-700 dark:text-red-300">{error}</p>}
        </>
      )}
    </Shell>
  );
}
