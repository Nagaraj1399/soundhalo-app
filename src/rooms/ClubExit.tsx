import { useEffect, useRef, useState } from 'react';
import { playExitBeaconBurst, unlockSpatialAudio } from '../lib/soundway';
import type { ClubExitView } from '../../server/club';
import { Button } from './ui';

const OFFLINE_TIMEOUT_MS = 12_000;

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function speakLine(text: string, lang: 'en-US' | 'hi-IN'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.96;
    u.volume = 1;
    window.speechSynthesis.speak(u);
  } catch {
    // Ignore speech errors on devices without TTS voices
  }
}

export function ClubExit({ code, exitId }: { code: string; exitId: string }) {
  const [started, setStarted] = useState(false);
  const [view, setView] = useState<ClubExitView | null>(null);
  const [offlineDuringAlarm, setOfflineDuringAlarm] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const wakeRef = useRef<WakeLockSentinelLike | null>(null);
  const clockOffsetRef = useRef(0);
  const lastHeardRef = useRef(Date.now());
  const lastSlotPlayedRef = useRef(-1);
  const langTurnRef = useRef(0);
  const viewRef = useRef<ClubExitView | null>(null);
  viewRef.current = view;

  // Keep screen awake once started
  useEffect(() => {
    if (!started) return;
    let active = true;
    const requestWake = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock;
        if (wl && active) {
          wakeRef.current = await wl.request('screen');
        }
      } catch {
        // Wake Lock API unsupported or blocked in iframe
      }
    };
    void requestWake();
    const onVis = () => {
      if (!document.hidden) void requestWake();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void wakeRef.current?.release().catch(() => {});
      wakeRef.current = null;
    };
  }, [started]);

  // Connect SSE stream once started
  useEffect(() => {
    if (!started) return;
    lastHeardRef.current = Date.now();
    const es = new EventSource(`/api/club/${encodeURIComponent(code)}/stream?exit=${encodeURIComponent(exitId)}`);

    es.onmessage = (e) => {
      try {
        const next = JSON.parse(e.data) as ClubExitView;
        clockOffsetRef.current = next.serverNowMs - Date.now();
        lastHeardRef.current = Date.now();
        setOfflineDuringAlarm(false);
        setNotFound(false);
        setView(next);
      } catch {
        // ignore malformed frame
      }
    };
    es.addEventListener('beat', () => {
      lastHeardRef.current = Date.now();
      setOfflineDuringAlarm(false);
    });
    es.onerror = () => {
      if (!viewRef.current) setNotFound(true);
    };

    // Scheduler: checks 12-second connection loss and server-assigned speech/sound slots
    const timer = window.setInterval(() => {
      const cur = viewRef.current;
      if (!cur) return;

      const silentMs = Date.now() - lastHeardRef.current;
      if (cur.alarm && silentMs >= OFFLINE_TIMEOUT_MS) {
        setOfflineDuringAlarm(true);
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        return;
      }

      if (!cur.alarm || !cur.soundAllowed || cur.status !== 'open') {
        lastSlotPlayedRef.current = -1;
        // Closed or smoky exits stay completely silent so sound never pulls people towards smoke.
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        return;
      }

      if (cur.status === 'open' && cur.soundAllowed && cur.slotIndex >= 0) {
        const serverNow = Date.now() + clockOffsetRef.current;
        const slotNumber = Math.floor(Math.max(0, serverNow - cur.epochMs) / cur.slotMs);
        const activeTurn = slotNumber % cur.slotCount;
        if (activeTurn === cur.slotIndex && slotNumber !== lastSlotPlayedRef.current) {
          lastSlotPlayedRef.current = slotNumber;
          // 1) Wide-band locating noise bursts (200 Hz to 8 kHz)
          playExitBeaconBurst(0.75);
          // 2) Spoken 'Exit here' alternating English and Hindi right after the bursts
          const hi = langTurnRef.current++ % 2 === 1;
          window.setTimeout(() => {
            const latest = viewRef.current;
            if (
              !latest ||
              !latest.soundAllowed ||
              latest.status !== 'open' ||
              Date.now() - lastHeardRef.current >= OFFLINE_TIMEOUT_MS
            ) {
              return;
            }
            speakLine(hi ? 'यहाँ से बाहर निकलें' : 'Exit here', hi ? 'hi-IN' : 'en-US');
          }, 520);
        }
      }
    }, 200);

    return () => {
      window.clearInterval(timer);
      es.close();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [started, code, exitId]);

  const startDevice = () => {
    unlockSpatialAudio();
    setStarted(true);
  };

  if (!started) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0b0e0c] px-6 text-center text-slate-100">
        <div className="w-full max-w-md space-y-6 rounded-2xl border border-line bg-[#141a16] p-8">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-400">Talking exit device</p>
          <h1 className="font-display text-3xl font-bold text-white">Exit: {exitId}</h1>
          <p className="text-base text-slate-300">
            Place this phone, tablet, or TV beside the door, plugged into power, with volume at maximum.
            After one tap it stays dark and quiet until an alarm sounds.
          </p>
          <Button className="w-full min-h-14 text-lg" onClick={startDevice}>
            Start this exit
          </Button>
          <p className="text-xs text-slate-400">Club code: {code.toUpperCase()}</p>
        </div>
      </div>
    );
  }

  // Connection lost for 12 s during an alarm -> Follow staff, NO sound
  if (offlineDuringAlarm) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#1c1917] px-6 text-center text-amber-100">
        <h1 className="font-display text-5xl font-extrabold tracking-tight sm:text-7xl">
          Follow staff
        </h1>
        <p className="mt-6 max-w-md text-xl text-amber-200">
          Connection lost during alarm. Sound is muted for safety.
        </p>
      </main>
    );
  }

  // Alarm + Open exit -> Full bright green screen, huge EXIT + arrow
  if (view?.status === 'open') {
    return (
      <main
        role="alert"
        aria-live="assertive"
        className="flex min-h-screen flex-col items-center justify-center bg-[#0f7a30] px-6 text-center text-white"
      >
        <div aria-hidden="true" className="text-[8rem] font-black leading-none sm:text-[11rem]">
          ↓
        </div>
        <h1 className="font-display mt-2 text-7xl font-black tracking-wider sm:text-9xl">EXIT</h1>
        <p className="mt-4 text-3xl font-bold text-green-50 sm:text-4xl">{view.exitName}</p>
        <p className="mt-3 text-xl font-medium text-green-100">Exit here · यहाँ से बाहर निकलें</p>
      </main>
    );
  }

  // Alarm + Closed or smoky exit -> Full red screen, big cross, 'Not this way'
  if (view?.status === 'blocked') {
    return (
      <main
        role="alert"
        aria-live="assertive"
        className="flex min-h-screen flex-col items-center justify-center bg-[#9b1c1c] px-6 text-center text-white"
      >
        <div aria-hidden="true" className="text-[8rem] font-black leading-none sm:text-[11rem]">
          ✕
        </div>
        <h1 className="font-display mt-2 text-5xl font-black tracking-tight sm:text-7xl">
          Not this way
        </h1>
        <p className="mt-4 text-2xl font-bold text-red-100 sm:text-3xl">{view.exitName}</p>
        <p className="mt-2 text-lg text-red-100">इधर रास्ता बंद है · Go to a green exit</p>
        <p className="mt-4 text-sm text-red-200/90">Silent on purpose. Only clear exits make sound.</p>
      </main>
    );
  }

  // Normal standby: dark and quiet with only the exit name
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#050706] px-6 text-center text-slate-400">
      <h1 className="font-display text-3xl font-semibold text-slate-300">
        {view?.exitName ?? exitId}
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        {notFound ? 'Club code not active. Check the desk link.' : `${view?.hallName ?? 'Demo club'} · Quiet standby`}
      </p>
    </main>
  );
}
