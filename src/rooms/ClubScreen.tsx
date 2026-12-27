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
      className="flex min-h-screen w-full items-center justify-center bg-[#0e1410] p-4 text-white lg:h-screen lg:overflow-hidden lg:p-6"
    >
      <div className="grid w-full max-w-[1840px] gap-4 lg:h-full lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-center lg:gap-6">
        {/* Left: big message + clear vs blocked exits */}
        <div className="flex flex-col justify-center gap-4 text-left lg:h-full lg:gap-5">
          <div className="rounded-2xl border-2 border-green-400 bg-[#0d3b1e] px-6 py-5 lg:px-7 lg:py-6">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-green-300 lg:text-sm">
              {view.hall.name}
            </p>
            <h1 className="font-display mt-2 text-3xl font-black leading-[1.06] tracking-tight text-white sm:text-4xl lg:text-5xl xl:text-6xl">
              Music off. Fire. Walk to the green exits.
            </h1>
            <p className="mt-3 text-lg font-semibold text-green-200 sm:text-xl lg:text-2xl xl:text-3xl">
              संगीत बंद। आग। हरे निकास की ओर चलें।
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:gap-3">
            {view.hall.exits.map((e) => {
              const open = view.openExitIds.includes(e.id);
              return (
                <div
                  key={e.id}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 text-base font-bold lg:text-xl xl:px-5 xl:py-3.5 xl:text-2xl ${
                    open
                      ? 'border border-green-400/70 bg-green-700 text-white'
                      : 'border border-red-800/80 bg-red-950/85 text-red-200'
                  }`}
                >
                  <span className={open ? '' : 'line-through'}>
                    {open ? '→ ' : '✕ '}
                    {e.name}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider lg:text-sm">
                    {open ? 'Clear · Sound on' : 'Not this way · Silent'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: whole map fitting cleanly inside 720p and 1080p */}
        <div className="flex h-full min-h-[320px] items-center justify-center lg:max-h-[calc(100vh-3rem)]">
          <HallMap2D
            hall={view.hall}
            smoke={view.smoke}
            closedExits={view.closedExits}
            bigScreen
            className="h-full border-2 border-slate-600"
          />
        </div>
      </div>
    </main>
  );
}
