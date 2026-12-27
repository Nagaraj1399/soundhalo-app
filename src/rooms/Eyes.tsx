import { useEffect, useRef, useState } from 'react';
import { findPeople, loadEyes } from '../lib/eyes';
import { shrinkToJpegBase64 } from '../lib/image';
import type { Box } from '../shared/people';

/**
 * The camera AI, for real. A small network finds people inside this browser.
 * It counts bodies. It has no face recognition, and no picture is kept.
 */
type Look = { exit: 'clear' | 'blocked' | 'cannot tell'; smoke: 'yes' | 'no' | 'cannot tell'; why: string };
type Source = 'none' | 'photo' | 'camera';

export function Eyes() {
  const [source, setSource] = useState<Source>('none');
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [ms, setMs] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [size, setSize] = useState({ w: 16, h: 9 });
  const [look, setLook] = useState<Look | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const live = useRef(false);
  const raw = useRef<File | null>(null);

  const stop = () => { live.current = false; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => stop, []);

  const paint = (pic: CanvasImageSource, w: number, h: number, found: Box[]) => {
    const c = cv.current!; if (c.width !== w) { c.width = w; c.height = h; }
    const x = c.getContext('2d')!;
    x.drawImage(pic, 0, 0, w, h);
    x.lineWidth = Math.max(2, w / 420);
    for (const b of found) { x.strokeStyle = '#39ff88'; x.strokeRect(b.x, b.y, b.w, b.h); }
  };
  const fail = (e: unknown, words: string) => { console.error(e); setError(words); setBusy(''); };

  const openPhoto = async (f: File) => {
    stop(); setError(''); setLook(null); setBoxes([]); raw.current = f;
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height)); const w = Math.round(bmp.width * k); const h = Math.round(bmp.height * k);
      setSource('photo'); setSize({ w, h });
      setBusy('Looking');
      await new Promise((r) => requestAnimationFrame(r));
      paint(bmp, w, h, []);
      await loadEyes();
      const t0 = performance.now();
      const small = document.createElement('canvas'); small.width = w; small.height = h; small.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      const found = await findPeople(small, w, h, w > h ? 4 : 3);
      setMs(performance.now() - t0); setBoxes(found); paint(bmp, w, h, found); setBusy('');
    } catch (e) { fail(e, 'That picture did not open. Try a JPG or PNG.'); }
  };
  const openCamera = async () => {
    stop(); setError(''); setLook(null); setBoxes([]); raw.current = null; setBusy('Starting the camera');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: 960, facingMode: 'environment' }, audio: false });
      stream.current = s; const v = video.current!; v.srcObject = s; await v.play();
      setSource('camera'); setSize({ w: v.videoWidth, h: v.videoHeight }); setBusy('Loading the AI');
      await loadEyes(); setBusy(''); live.current = true;
      while (live.current) {
        const t0 = performance.now();
        const found = await findPeople(v, v.videoWidth, v.videoHeight, 1);
        if (!live.current) break;
        paint(v, v.videoWidth, v.videoHeight, found); setBoxes(found); setMs(performance.now() - t0);
        await new Promise((r) => setTimeout(r, 60));
      }
    } catch (e) { fail(e, 'The camera did not start. Allow it in the browser, or choose a picture.'); }
  };
  const askExit = async () => {
    setError(''); setLook(null); setBusy('Asking Gemini');
    try {
      let file = raw.current;
      if (!file) {
        const v = video.current!; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0);
        file = new File([await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.85))], 'now.jpg', { type: 'image/jpeg' });
      }
      const r = await fetch('/api/club/look', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageBase64: await shrinkToJpegBase64(file, 1280) }) });
      const a = await r.json();
      if (!r.ok) throw new Error(a.error);
      setLook(a as Look); setBusy('');
    } catch (e) { fail(e, e instanceof Error && e.message ? e.message : 'The AI did not answer. Try again.'); }
  };

  const btn = 'grid min-h-14 cursor-pointer place-items-center rounded-xl px-6 text-lg font-semibold focus-within:outline-2';
  return (
    <main className="min-h-screen bg-[#0f1210] text-slate-100">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-5 py-5 sm:px-8">
        <a href="/" className="font-display text-xl font-bold hover:underline">SoundHalo</a>
        <a href="/?halo-demo" className="grid min-h-11 place-items-center text-base font-medium hover:underline">See it in the 3D club</a>
      </header>
      <div className="mx-auto max-w-[1240px] px-5 pb-20 sm:px-8">
        <h1 className="font-display max-w-4xl text-4xl font-bold leading-[1.05] sm:text-6xl">Your camera can count the crowd</h1>
        <p className="mt-4 max-w-3xl text-lg text-slate-300 sm:text-xl">The AI runs inside this browser. It counts bodies, not faces, and keeps no picture.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" onClick={() => void openCamera()} className={`${btn} bg-[#39ff88] text-[#04230f] hover:bg-[#7bffb0]`}>Use this camera</button>
          <label className={`${btn} bg-white/12 hover:bg-white/20`}>Choose a crowd picture
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openPhoto(f); }} />
          </label>
        </div>
        {error && <p role="alert" className="mt-5 text-lg font-semibold text-[#ff8a6b]">{error}</p>}

        <div className={source === 'none' ? 'hidden' : 'mt-8 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]'}>
          <canvas ref={cv} role="img" aria-label={`Camera picture with ${boxes.length} people marked`} className="max-h-[78vh] w-full rounded-lg bg-black object-contain" style={{ aspectRatio: `${size.w}/${size.h}` }} />
          <div>
            <p className="text-lg text-slate-300">People the AI sees</p>
            <p className="font-display text-8xl font-bold tabular-nums">{busy === 'Looking' ? '…' : boxes.length}</p>
            <p className="mt-2 text-base text-slate-300" role="status">{busy || (ms ? `${(ms / 1000).toFixed(1)} seconds on this device` : '')}</p>
            <div className="mt-8 border-t border-white/20 pt-6">
              <h2 className="text-2xl font-bold">Is this exit clear?</h2>
              {look ? (
                <div className="mt-3" role="status">
                  <p className={`font-display text-4xl font-bold capitalize ${look.exit === 'clear' ? 'text-[#5dff9d]' : look.exit === 'blocked' ? 'text-[#ff8a6b]' : 'text-[#ffd479]'}`}>{look.exit}</p>
                  <p className="mt-2 text-lg">{look.why}</p>
                  <p className="mt-1 text-base text-slate-300">Smoke or fire: {look.smoke}</p>
                </div>
              ) : <p className="mt-2 text-base text-slate-300">Point the camera at a door. This check sends one picture to Google Gemini.</p>}
              <button type="button" disabled={Boolean(busy)} onClick={() => void askExit()} className={`${btn} mt-4 w-full bg-white text-black hover:bg-slate-200 disabled:opacity-50`}>{look ? 'Check again' : 'Check the exit'}</button>
            </div>
          </div>
        </div>
        <video ref={video} playsInline muted className="hidden" />
        <p className="mt-10 max-w-3xl text-base text-slate-400">It misses people who hide each other, stand far away or stand in the dark, so a real club must measure its error first and round up. A person still walks to every exit.</p>
      </div>
    </main>
  );
}
