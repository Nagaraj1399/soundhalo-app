import { useState, type ChangeEvent, type FormEvent } from 'react';
import { cleanPlan, savePlan, splitRoute, type SafetyPlan } from '../shared/safety';
import { Button } from './ui';

const field = 'mt-1 w-full rounded-lg border border-slate-400 bg-transparent px-3.5 py-3 text-lg dark:border-slate-600';
const CHECK_NOTE = 'Check these steps with staff by walking the way once.';

async function shrinkToJpegBase64(file: File, maxDim = 1280): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that picture.'));
      el.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('Could not read that picture.');
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare that picture.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    return dataUrl.split(',')[1] ?? '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

function speak(text: string): void {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-IN';
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

export function SafetySetup({ plan, onSaved }: { plan: SafetyPlan; onSaved: (p: SafetyPlan) => void }) {
  const [p, setP] = useState(plan);
  const [route, setRoute] = useState(plan.route.join('\n'));
  const [mapRoom, setMapRoom] = useState('');
  const [readingMap, setReadingMap] = useState(false);
  const [mapStatus, setMapStatus] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const readExitMap = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readingMap) return;
    setMapError(null);
    setMapStatus(null);
    const room = mapRoom.trim();
    if (!room) {
      const msg = 'Enter your room number before taking a photo of the exit map.';
      setMapError(msg);
      speak(msg);
      return;
    }
    setReadingMap(true);
    try {
      const imageBase64 = await shrinkToJpegBase64(file, 1280);
      const res = await fetch('/api/exit-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, room }),
      });
      const body = (await res.json()) as { readable?: boolean; steps?: string[]; missing?: string; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'The exit map could not be read.');
      if (body.readable && Array.isArray(body.steps) && body.steps.length > 0) {
        setRoute(body.steps.join('\n'));
        setMapStatus(CHECK_NOTE);
        speak(CHECK_NOTE);
      } else {
        const msg = body.missing || 'The exit map could not be read clearly. Try a closer photo or ask staff.';
        setMapError(msg);
        speak(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'The exit map could not be read.';
      setMapError(msg);
      speak(msg);
    } finally {
      setReadingMap(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const next = cleanPlan({ ...p, route: splitRoute(route) });
    if (!next.route.length) return setNote('Add your way out first.');
    if (p.contactPhone && !next.contactPhone) return setNote('Check the phone number.');
    if (!savePlan(next)) return setNote('This phone could not save the plan.');
    onSaved(next);
  };

  return (
    <form onSubmit={save} className="space-y-6">
      <h1 className="font-display text-4xl font-bold">Your way out</h1>
      <p className="text-lg">When you arrive, walk the exit route once with the staff. Save it in your own words.</p>
      <fieldset className="space-y-2">
        <legend className="font-semibold">In an alarm, I want to</legend>
        {(['hear', 'see'] as const).map((m) => (
          <label key={m} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line px-4 text-lg">
            <input type="radio" name="mode" className="h-5 w-5" checked={p.mode === m} onChange={() => setP({ ...p, mode: m })} />
            {m === 'hear' ? 'Hear it spoken' : 'See it and feel it'}
          </label>
        ))}
      </fieldset>
      <section aria-label="Read the exit map" className="space-y-4 rounded-xl border border-line bg-card p-5">
        <h2 className="font-display text-xl font-semibold">Read the exit map on the door</h2>
        <label className="block font-semibold">Room number on the map
          <input
            value={mapRoom}
            maxLength={24}
            onChange={(e) => { setMapRoom(e.target.value); setMapError(null); }}
            placeholder="209"
            className={field}
          />
        </label>
        <label
          htmlFor="exit-map-photo"
          aria-disabled={readingMap}
          className={`flex min-h-14 w-full items-center justify-center rounded-full border border-line bg-card px-6 text-center text-lg font-semibold hover:border-slate-400 focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-brand-500 dark:focus-within:outline-white ${readingMap ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}
        >
          <span>{readingMap ? 'Reading...' : 'Take a photo of the exit map'}</span>
          <input
            id="exit-map-photo"
            type="file"
            accept="image/*"
            capture="environment"
            disabled={readingMap}
            onChange={(e) => void readExitMap(e)}
            aria-describedby="exit-map-note"
            className="sr-only"
          />
        </label>
        <p id="exit-map-note" className="text-sm text-slate-600 dark:text-slate-300">
          The photo is shrunk on your phone and sent to Google Gemini to read the route. It is not stored. Always check the steps by walking the way once with staff.
        </p>
        {mapStatus && <p role="status" className="text-lg font-semibold text-brand-700 dark:text-brand-300">{mapStatus}</p>}
        {mapError && <p role="alert" className="text-lg font-medium text-red-700 dark:text-red-300">{mapError}</p>}
      </section>
      <label className="block font-semibold">Steps to the exit
        <textarea rows={5} value={route} onChange={(e) => setRoute(e.target.value)} className={field} aria-describedby="route-tip" />
      </label>
      <p id="route-tip" className="text-slate-600 dark:text-slate-300">One step per line. You can use the microphone on your keyboard. Example: Right from my door. Pass four doors. Stairs on the left.</p>
      <label className="block font-semibold">Hotel and room
        <input value={p.place} maxLength={80} onChange={(e) => setP({ ...p, place: e.target.value })} className={field} />
      </label>
      <label className="block font-semibold">Contact name
        <input value={p.contactName} maxLength={40} onChange={(e) => setP({ ...p, contactName: e.target.value })} className={field} />
      </label>
      <label className="block font-semibold">Contact phone
        <input type="tel" value={p.contactPhone} onChange={(e) => setP({ ...p, contactPhone: e.target.value })} className={field} />
      </label>
      <p className="text-slate-600 dark:text-slate-300">This stays on your phone. Your hotel and room are sent only if you ask for help or do not answer after an alarm.</p>
      {note && <p role="alert" className="text-lg font-medium text-red-700 dark:text-red-300">{note}</p>}
      <Button type="submit" className="min-h-16 w-full text-xl">Save my way out</Button>
    </form>
  );
}
