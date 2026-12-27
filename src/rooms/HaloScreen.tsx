import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { ClubScreenView } from '../../server/club';
import { DEFAULT_HALL, cellIndex } from '../shared/hall';
import { haloPlan, type HaloPlan } from '../shared/halo';
import { VOICE, type VoiceLine } from './haloVoice';

const HaloStage = lazy(() => import('../twin/HaloStage'));
const GREEN = '#39ff88';

/** Sound for one screen: the club's own music, which this page can stop by itself, and Halo's call from the clear side. */
export class HaloSound {
  ctx = new AudioContext();
  music = this.ctx.createGain();
  noise: AudioBuffer;
  timer = 0;
  beat = 0;
  next = 0;

  constructor() {
    this.music.gain.value = 0.5;
    this.music.connect(this.ctx.destination);
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.next = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 60);
    void this.ctx.resume();
  }

  tone(type: OscillatorType, f0: number, f1: number, at: number, len: number, vol: number) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + len);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + len);
    o.connect(g).connect(this.music);
    o.start(at);
    o.stop(at + len);
  }

  schedule() {
    while (this.next < this.ctx.currentTime + 0.2) {
      const step = this.beat++;
      const t = this.next;
      this.next += 0.25; // eighth notes at 120 bpm
      if (step % 2 === 0) this.tone('sine', 130, 44, t, 0.28, 0.9);
      const root = [55, 65.41, 49, 73.42][Math.floor(step / 8) % 4];
      if (step % 2 === 1) this.tone('sawtooth', root, root, t, 0.2, 0.22);
      if (step % 4 === 2) for (const k of [4, 5, 6]) this.tone('triangle', root * k, root * k, t, 0.35, 0.08);
      const h = this.ctx.createBufferSource();
      const hp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      h.buffer = this.noise;
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      h.connect(hp).connect(g).connect(this.music);
      h.start(t);
      h.stop(t + 0.07);
    }
  }

  setMusic(on: boolean) {
    const g = this.music.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, on ? 0.6 : 0.02);
  }

  /** Wide-band burst from one side only, so ears can point to it. */
  call(side: 'left' | 'right') {
    const t = this.ctx.currentTime + 0.02;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side === 'left' ? -1 : 1;
    pan.connect(this.ctx.destination);
    for (let i = 0; i < 3; i++) {
      const s = this.ctx.createBufferSource();
      const bp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      s.buffer = this.noise;
      bp.type = 'highpass';
      bp.frequency.value = 250;
      g.gain.setValueAtTime(0.0001, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.55, t + i * 0.16 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.16 + 0.12);
      s.connect(bp).connect(g).connect(pan);
      s.start(t + i * 0.16);
      s.stop(t + i * 0.16 + 0.13);
    }
  }

  private line: AudioBufferSourceNode | null = null;
  private lineNo = 0;
  /** One of Halo's recorded lines, from the middle or from one side. Resolves when it has been said. */
  async say(id: VoiceLine, side: 'left' | 'right' | null = null) {
    const no = ++this.lineNo;
    try { this.line?.stop(); } catch { /* already over */ }
    const raw = Uint8Array.from(atob(VOICE[id]), (c) => c.charCodeAt(0));
    const buf = await this.ctx.decodeAudioData(raw.buffer);
    if (no !== this.lineNo) return;
    const src = this.ctx.createBufferSource();
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = side === 'left' ? -0.8 : side === 'right' ? 0.8 : 0;
    src.buffer = buf;
    src.connect(pan).connect(this.ctx.destination);
    src.start();
    this.line = src;
    await new Promise<void>((done) => { src.onended = () => done(); });
  }

  close() {
    window.clearInterval(this.timer);
    void this.ctx.close();
  }
}

/** Draws Halo at (x, ground) with height h. `dir` 1 runs right, -1 runs left; phase in steps. `wait` raises one flat hand. */
function drawHalo(c: CanvasRenderingContext2D, x: number, ground: number, h: number, dir: number, phase: number, wait = false) {
  const u = h / 100;
  const s = Math.sin(phase);
  const k = Math.cos(phase);
  const bob = wait ? 0 : Math.abs(k) * 3;
  c.save();
  c.translate(x, ground - bob * u);
  c.scale(dir * u, u);
  c.strokeStyle = c.fillStyle = GREEN;
  c.lineCap = c.lineJoin = 'round';
  const limb = (w: number, pts: number[]) => {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  };
  const reach = (ox: number, oy: number, a: number, l1: number, b: number, l2: number) => {
    const x1 = ox + Math.sin(a) * l1;
    const y1 = oy + Math.cos(a) * l1;
    return [ox, oy, x1, y1, x1 + Math.sin(b) * l2, y1 + Math.cos(b) * l2];
  };
  if (wait) {
    limb(8.5, [-4, -46, -6, -23, -6, -2]);
    limb(8.5, [4, -46, 6, -23, 6, -2]);
    limb(15, [0, -48, 0, -70]);
    limb(6.5, [8, -74, 17, -86, 17, -104]);
    limb(6.5, [-8, -74, -13, -60, -10, -47]);
  } else {
    const leg = (q: number, r: number) => limb(8.5, reach(0, -46, q * 0.95 + 0.12, 23, q * 0.95 + 0.12 - 0.35 - Math.max(0, r) * 1.45, 23));
    const arm = (q: number) => limb(6.5, reach(7, -73, -q * 0.95, 14, -q * 0.95 + 1.5, 13));
    leg(-s, -k);
    arm(-s);
    limb(15, [0, -48, 7, -70]);
    leg(s, k);
    arm(s);
  }
  const hx = wait ? 0 : 11;
  c.beginPath();
  c.arc(hx, -87, 8, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#ffffff';
  c.lineWidth = 2.4;
  c.beginPath();
  c.ellipse(hx, -101, 11, 3.2, 0, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

/** One screen the club already has. In the show it plays visuals; in a fire Halo runs on it towards a clear door. */
export function HaloScreen({ code, leftExit, rightExit, deskKey }: { code: string; leftExit: string; rightExit: string; deskKey?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [view, setView] = useState<ClubScreenView | null>(null);
  const [plan, setPlan] = useState<HaloPlan>({ mode: 'show', directions: [] });
  const [started, setStarted] = useState(false);
  const [missing, setMissing] = useState(false);
  const planRef = useRef(plan);
  planRef.current = plan;
  const [solid, setSolid] = useState(false);
  const sound = useRef<HaloSound | null>(null);
  const heard = useRef(performance.now());
  const lastWay = useRef<string | null>(null);
  const hall = view?.hall ?? DEFAULT_HALL;
  const door = (id: string) => hall.exits.find((e) => e.id === id)?.name ?? id;

  useEffect(() => {
    const es = new EventSource(`/api/club/${encodeURIComponent(code)}/stream?screen=1`);
    es.onmessage = (e) => {
      heard.current = performance.now();
      setMissing(false);
      setView(JSON.parse(e.data) as ClubScreenView);
    };
    es.addEventListener('beat', () => { heard.current = performance.now(); });
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setMissing(true); };
    return () => es.close();
  }, [code]);

  // Recompute at once on news, and every half second so a lost link is noticed
  useEffect(() => {
    const update = () => {
      const next = haloPlan({
        alarm: view?.alarm ?? false,
        leftExit,
        rightExit,
        openExitIds: view?.openExitIds ?? [],
        silentMs: performance.now() - heard.current,
      });
      setPlan((p) => (p.mode === next.mode && p.directions.join() === next.directions.join() ? p : next));
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [view, leftExit, rightExit]);

  // Music stops by itself, then Halo calls from the clear side only
  useEffect(() => {
    const s = sound.current;
    if (!started || !s) return;
    s.setMusic(plan.mode === 'show');
    if (plan.mode === 'show') { lastWay.current = null; return; }
    if (plan.mode !== 'run') { void s.say('none'); return; }
    const turned = lastWay.current !== null && lastWay.current !== plan.directions.join();
    lastWay.current = plan.directions.join();
    void s.say(turned && plan.directions.length === 1 ? 'turn' : 'fire', plan.directions.length === 1 ? plan.directions[0] : null);
    let turn = 0;
    const call = () => s.call(plan.directions[turn++ % plan.directions.length]);
    const first = window.setTimeout(call, 2700);
    const id = window.setInterval(call, 2400);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [plan, started]);

  useEffect(() => () => sound.current?.close(), []);

  // Flat drawing: only until the 3D figure is up, or for good on a screen without 3D graphics
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || solid) return;
    const c = cv.getContext('2d')!;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const t = still ? 0.4 : ms / 1000;
      const p = planRef.current;
      if (p.mode === 'show') {
        const beat = Math.exp(-((t * 2) % 1) * 4);
        c.fillStyle = '#140a24';
        c.fillRect(0, 0, w, h);
        for (let i = 0; i < 7; i++) {
          const x = w * (0.5 + 0.46 * Math.sin(t * 0.5 + i * 0.9));
          const g = c.createRadialGradient(x, h * 0.95, 0, x, h * 0.95, h * (0.65 + beat * 0.2));
          g.addColorStop(0, ['#ff4fa3', '#7a5cff', '#2bb8ff', '#ffb13d'][i % 4] + 'aa');
          g.addColorStop(1, '#00000000');
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
        }
        return;
      }
      c.fillStyle = p.mode === 'run' ? '#02170c' : '#1a1204';
      c.fillRect(0, 0, w, h);
      if (p.mode === 'off') return;
      const size = Math.min(h * 0.62, w * 0.4);
      const ground = h * 0.91;
      if (p.mode === 'wait') {
        drawHalo(c, w / 2, ground, size, 1, 0, true);
        return;
      }
      const both = p.directions.length === 2;
      const speed = size * 1.15; // pixels a second
      for (const d of p.directions) {
        const dir = d === 'right' ? 1 : -1;
        const lane = both ? w / 2 : w;
        const from = both ? w / 2 : dir > 0 ? 0 : w;
        const span = lane + size;
        const n = Math.max(2, Math.floor(span / (size * 1.05)));
        c.save();
        c.beginPath();
        if (both) c.rect(dir > 0 ? w / 2 : 0, 0, w / 2, h);
        else c.rect(0, 0, w, h);
        c.clip();
        for (let i = 0; i < n; i++) {
          const go = (t * speed + (i * span) / n) % span;
          drawHalo(c, from + dir * (go - size / 2), ground, size, dir, t * 10.5 + i * 1.3);
        }
        c.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [solid]);

  const start = () => {
    sound.current ??= new HaloSound();
    setStarted(true);
  };

  const post = (path: string, body: object) =>
    fetch(`/api/club/${encodeURIComponent(code)}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: deskKey, ...body }),
    });
  const exitCell = (id: string) => hall.exits.find((e) => e.id === id)!.cell;
  const smokeAt = (id: string) => view?.smoke.includes(exitCell(id)) ?? false;
  const btn = 'min-h-12 cursor-pointer rounded-xl px-5 text-base font-semibold';

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden bg-black text-white">
      <div className="relative min-h-0 flex-1">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <Suspense fallback={null}>
          <HaloStage plan={plan} onReady={setSolid} />
        </Suspense>
        <p role="status" className="sr-only">
          {plan.mode === 'show' ? 'Club show' : plan.mode === 'run' ? `Fire. Follow Halo to the ${plan.directions.map((d) => door(d === 'left' ? leftExit : rightExit)).join(' or the ')}` : 'Fire. Follow the staff and the exit signs.'}
        </p>
        {plan.mode === 'run' && plan.directions.includes('left') && (
          <p className="font-display absolute left-[3vw] top-[3vh] rounded-xl bg-green-700 px-5 py-2 text-[clamp(18px,3vw,54px)] font-bold">← {door(leftExit)}</p>
        )}
        {plan.mode === 'run' && plan.directions.includes('right') && (
          <p className="font-display absolute right-[3vw] top-[3vh] rounded-xl bg-green-700 px-5 py-2 text-[clamp(18px,3vw,54px)] font-bold">{door(rightExit)} →</p>
        )}
        {(plan.mode === 'wait' || plan.mode === 'off') && (
          <p className="font-display absolute inset-x-6 top-[4vh] text-center text-[clamp(24px,5vw,84px)] font-bold leading-tight">
            {plan.mode === 'wait' ? 'Not this way. Follow the staff.' : 'Follow the exit signs and the staff.'}
          </p>
        )}
        {!started && (
          <div className="absolute inset-0 grid place-items-center bg-black/55 p-6 text-center">
            <div className="max-w-xl">
              <h1 className="font-display text-4xl font-bold sm:text-5xl">{missing ? 'This club code is not active' : 'Halo is ready on this screen'}</h1>
              {!missing && (
                <>
                  <p className="mt-3 text-lg text-slate-200">Left of this screen: {door(leftExit)}. Right: {door(rightExit)}.</p>
                  <button type="button" onClick={start} className={`${btn} mt-6 bg-[#39ff88] text-lg text-[#04230f]`}>Start the music</button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {deskKey && (
        <div className="flex flex-wrap items-center gap-2 bg-[#101412] p-3">
          {!view?.alarm ? (
            <button type="button" onClick={() => { start(); void post('smoke', { cell: cellIndex(6, 1, hall.cols), on: true }); }} className={`${btn} bg-[#ff5a2b] text-[#250700]`}>Start a fire</button>
          ) : (
            <>
              {[leftExit, rightExit].map((id) => (
                <button key={id} type="button" aria-pressed={smokeAt(id)} onClick={() => void post('smoke', { cell: exitCell(id), on: !smokeAt(id) })} className={`${btn} ${smokeAt(id) ? 'bg-red-800' : 'bg-[#26302b]'}`}>
                  {smokeAt(id) ? 'Clear smoke at' : 'Smoke at'} {door(id).toLowerCase()}
                </button>
              ))}
              <button type="button" onClick={() => void post('clear', {})} className={`${btn} bg-[#26302b]`}>All clear</button>
            </>
          )}
          <a href={`/?halo=${code}&left=${rightExit}&right=${leftExit}`} target="_blank" rel="noreferrer" className={`${btn} grid place-items-center bg-[#26302b]`}>Open the opposite screen</a>
          <a href="/" className={`${btn} grid place-items-center text-slate-300`}>Home</a>
        </div>
      )}
    </main>
  );
}

/** Opens a fresh club and turns this computer or TV into one of its Halo screens, with test buttons. */
export function HaloScreenDemo() {
  const [club, setClub] = useState<{ code: string; key: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/club', { method: 'POST' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((c: { code: string; key: string }) => { if (live) setClub(c); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  if (!club) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#111412] text-lg text-slate-200">
        {failed ? 'Could not open the demo. Reload to try again.' : 'Opening the club...'}
      </main>
    );
  }
  return <HaloScreen code={club.code} leftExit="garden" rightExit="main" deskKey={club.key} />;
}
