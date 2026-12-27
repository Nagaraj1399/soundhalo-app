import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_HALL,
  describeClubRoute,
  generalClubAlarmCopy,
  type ClubLang,
} from '../shared/hall';
import type { ClubGuestView } from '../../server/club';
import { unlockSpatialAudio } from '../lib/soundway';
import { HallMap2D } from '../twin/HallMap2D';
import { Button, Card, Shell } from './ui';

function speakGuest(text: string, lang: ClubLang): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'hi' ? 'hi-IN' : 'en-US';
    u.rate = 0.96;
    window.speechSynthesis.speak(u);
  } catch {
    // ignore
  }
}

export function ClubGuest({ code, atCell }: { code: string; atCell: number | null }) {
  const initialCell = useMemo(() => {
    if (atCell !== null && Number.isInteger(atCell) && atCell >= 0 && atCell < DEFAULT_HALL.cells.length) {
      return atCell;
    }
    return DEFAULT_HALL.safePlaces[0].cell;
  }, [atCell]);

  const [mode, setMode] = useState<'hear' | 'see' | null>(null);
  const [lang, setLang] = useState<ClubLang>('en');
  const [token, setToken] = useState<string | null>(null);
  const [view, setView] = useState<ClubGuestView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const lastSpokenRef = useRef('');

  const tableInfo = useMemo(() => {
    const hall = view?.hall ?? DEFAULT_HALL;
    const cell = view?.cell ?? initialCell;
    return hall.safePlaces.find((p) => p.cell === cell) ?? null;
  }, [view, initialCell]);

  const joinClub = async (chosenMode: 'hear' | 'see') => {
    setErr(null);
    setJoining(true);
    unlockSpatialAudio();
    try {
      const r = await fetch(`/api/club/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cell: initialCell, mode: chosenMode, lang }),
      });
      const data = (await r.json()) as { token?: string; error?: string };
      if (!r.ok || !data.token) {
        setErr(data.error ?? 'Could not join this club.');
        setJoining(false);
        return;
      }
      setMode(chosenMode);
      setToken(data.token);
      setJoining(false);
    } catch {
      setErr('Could not reach the club server. Try again.');
      setJoining(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    const es = new EventSource(`/api/club/${encodeURIComponent(code)}/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (e) => {
      try {
        setView(JSON.parse(e.data) as ClubGuestView);
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, [code, token]);

  const alarmCopy = useMemo(() => {
    if (!view?.alarm) return null;
    if (view.notAtTable || !view.route) {
      return generalClubAlarmCopy(lang);
    }
    return describeClubRoute(view.cell, view.route, lang, view.hall);
  }, [view, lang]);

  useEffect(() => {
    if (!alarmCopy || mode !== 'hear') return;
    if (alarmCopy.spoken !== lastSpokenRef.current) {
      lastSpokenRef.current = alarmCopy.spoken;
      speakGuest(alarmCopy.spoken, lang);
    }
  }, [alarmCopy, mode, lang]);

  const toggleNotAtTable = async (next: boolean) => {
    if (!token) return;
    await fetch(`/api/club/${encodeURIComponent(code)}/not-at-table`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, notAtTable: next }),
    }).catch(() => {});
  };

  const markSafe = async () => {
    if (!token) return;
    await fetch(`/api/club/${encodeURIComponent(code)}/safe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }).catch(() => {});
  };

  if (!token) {
    return (
      <Shell>
        <Card>
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-400">
            {DEFAULT_HALL.name} · {tableInfo ? tableInfo.name : `Cell ${initialCell}`}
          </p>
          <h1 className="font-display text-3xl font-bold">Fire exit guide for your table</h1>
          <p className="text-base text-slate-300">
            Keep this page open. If there is an alarm, it gives you the clear exit from this table facing the stage.
            This phone does not track where you are.
          </p>

          <div className="flex gap-2" role="group" aria-label="Language">
            <Button
              tone={lang === 'en' ? 'main' : 'quiet'}
              onClick={() => setLang('en')}
              className="flex-1"
            >
              English
            </Button>
            <Button
              tone={lang === 'hi' ? 'main' : 'quiet'}
              onClick={() => setLang('hi')}
              className="flex-1"
            >
              हिन्दी
            </Button>
          </div>

          <div className="space-y-3 pt-2">
            <Button className="w-full min-h-14 text-lg" disabled={joining} onClick={() => void joinClub('hear')}>
              Speak alerts to me
            </Button>
            <Button
              tone="quiet"
              className="w-full min-h-14 text-lg"
              disabled={joining}
              onClick={() => void joinClub('see')}
            >
              Show me alerts
            </Button>
          </div>

          {err && (
            <p role="alert" className="text-sm font-semibold text-red-400">
              {err}
            </p>
          )}
        </Card>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-400">
            {view?.hall.name ?? DEFAULT_HALL.name}
          </p>
          <p className="text-sm text-slate-300">
            {view?.notAtTable
              ? 'General hall mode'
              : tableInfo
                ? `${tableInfo.name} (facing the stage)`
                : `Hall spot ${view?.cell ?? initialCell}`}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-400"
          >
            {lang === 'en' ? 'हिन्दी' : 'English'}
          </button>
        </div>
      </div>

      {view?.alarm && alarmCopy ? (
        <section
          role="alert"
          aria-live="assertive"
          className={`space-y-4 rounded-2xl border-2 p-6 ${
            view.safe
              ? 'border-green-500 bg-green-950/60'
              : view.route?.kind === 'stay' && !view.notAtTable
                ? 'border-red-500 bg-red-950/70'
                : 'border-green-400 bg-[#102d19]'
          }`}
        >
          <p className="text-sm font-bold uppercase tracking-wider text-green-300">
            {view.safe ? 'Marked safe' : lang === 'hi' ? 'आग की चेतावनी' : 'Fire alarm'}
          </p>
          <h1 className="font-display text-3xl font-extrabold text-white">{alarmCopy.headline}</h1>
          <p className="text-lg leading-relaxed text-slate-100">{alarmCopy.body}</p>

          <div className="flex flex-wrap gap-2">
            {view.hall.exits
              .filter((e) => view.openExitIds.includes(e.id))
              .map((e) => (
                <span key={e.id} className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-bold text-white">
                  Green exit: {e.name}
                </span>
              ))}
          </div>

          <HallMap2D
            hall={view.hall}
            smoke={view.smoke}
            closedExits={view.closedExits}
            route={view.notAtTable ? null : view.route}
            highlightCell={view.notAtTable ? null : view.cell}
          />

          <div className="flex flex-wrap gap-3 pt-1">
            {mode === 'hear' && (
              <Button onClick={() => speakGuest(alarmCopy.spoken, lang)}>
                {lang === 'hi' ? 'फिर से सुनें' : 'Repeat voice'}
              </Button>
            )}
            {!view.notAtTable ? (
              <Button tone="quiet" onClick={() => void toggleNotAtTable(true)}>
                I am not at this table
              </Button>
            ) : (
              <Button tone="quiet" onClick={() => void toggleNotAtTable(false)}>
                I am back at my table
              </Button>
            )}
            {!view.safe && (
              <Button tone="quiet" onClick={() => void markSafe()}>
                I am outside and safe
              </Button>
            )}
          </div>
        </section>
      ) : (
        <Card>
          <h1 className="font-display text-2xl font-bold text-white">Ready for alerts</h1>
          <p className="text-base text-slate-300">
            All clear at {view?.hall.name ?? DEFAULT_HALL.name}. If an alarm starts, this page will tell you which green exit to use and guide you to the exit voices.
          </p>
          <p className="text-sm text-slate-400">
            This phone does not track where you are. Directions use your table spot facing the stage unless you tap below.
          </p>
          <HallMap2D
            hall={view?.hall ?? DEFAULT_HALL}
            smoke={view?.smoke ?? []}
            closedExits={view?.closedExits ?? []}
            highlightCell={view?.notAtTable ? null : (view?.cell ?? initialCell)}
          />
          <div>
            {!view?.notAtTable ? (
              <Button tone="quiet" onClick={() => void toggleNotAtTable(true)}>
                I am not at this table
              </Button>
            ) : (
              <Button tone="quiet" onClick={() => void toggleNotAtTable(false)}>
                Use my table spot again
              </Button>
            )}
          </div>
        </Card>
      )}
    </Shell>
  );
}
