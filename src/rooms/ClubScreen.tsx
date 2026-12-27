import { useEffect, useRef, useState } from 'react';
import type { ClubScreenView } from '../../server/club';
import { HallMap2D } from '../twin/HallMap2D';

function speakBigScreen(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.94;
    u.volume = 1;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore speech errors
  }
}

export function ClubScreen({ code }: { code: string }) {
  const [view, setView] = useState<ClubScreenView | null>(null);
  const [soundArmed, setSoundArmed] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const lastSpokenAlarmRef = useRef(false);
  const soundArmedRef = useRef(false);
  soundArmedRef.current = soundArmed;

  useEffect(() => {
    const es = new EventSource(`/api/club/${encodeURIComponent(code)}/stream?screen=1`);
    es.onmessage = (e) => {
      try {
        const next = JSON.parse(e.data) as ClubScreenView;
        setNotFound(false);
        setView(next);
        if (next.alarm && !lastSpokenAlarmRef.current && soundArmedRef.current) {
          speakBigScreen('Music off. Fire. Walk to the green exits.');
        }
        lastSpokenAlarmRef.current = next.alarm;
      } catch {
        // ignore
      }
    };
    es.onerror = () => {
      setNotFound(true);
    };
    return () => {
      es.close();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [code]);

  // Repeat spoken alert gently every 14 seconds during alarm if enabled
  useEffect(() => {
    if (!view?.alarm || !soundArmed) return;
    const id = window.setInterval(() => {
      speakBigScreen('Music off. Fire. Walk to the green exits.');
    }, 14_000);
    return () => window.clearInterval(id);
  }, [view?.alarm, soundArmed]);

  // Normal state: nothing / quiet dark screen
  if (!view?.alarm) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#040504] px-6 text-center text-slate-600">
        {notFound && <p className="text-sm text-slate-500">Club code {code.toUpperCase()} not active.</p>}
        {!soundArmed && (
          <button
            type="button"
            onClick={() => setSoundArmed(true)}
            className="cursor-pointer rounded-full border border-slate-800 px-4 py-2 text-xs text-slate-500 hover:border-slate-600 hover:text-slate-300"
          >
            Tap once to allow spoken fire alert on this screen
          </button>
        )}
      </main>
    );
  }

  return (
    <main
      role="alert"
      aria-live="assertive"
      className="flex min-h-screen flex-col items-center justify-center bg-[#0e1410] px-4 py-6 text-white sm:px-8"
    >
      <div className="w-full max-w-5xl space-y-6 text-center">
        <div className="rounded-2xl border-2 border-green-400 bg-[#0d3b1e] px-6 py-5">
          <h1 className="font-display text-3xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl">
            Music off. Fire. Walk to the green exits.
          </h1>
          <p className="mt-2 text-lg font-semibold text-green-200 sm:text-2xl">
            संगीत बंद। आग। हरे निकास की ओर चलें।
          </p>
        </div>

        <HallMap2D
          hall={view.hall}
          smoke={view.smoke}
          closedExits={view.closedExits}
          bigScreen
          className="border-2 border-slate-600"
        />

        <div className="flex flex-wrap items-center justify-center gap-3 text-base font-bold sm:text-xl">
          {view.hall.exits.map((e) => {
            const open = view.openExitIds.includes(e.id);
            return (
              <span
                key={e.id}
                className={`rounded-xl px-4 py-2 ${
                  open ? 'bg-green-700 text-white' : 'bg-red-900/80 text-red-200 line-through'
                }`}
              >
                {open ? '→ ' : '✕ '}
                {e.name}
              </span>
            );
          })}
        </div>
      </div>
    </main>
  );
}
