import { fireChimePos } from '../shared/walk';

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/** Unlocks Web Audio on a user tap so HRTF sounds can play reliably. */
export function unlockSpatialAudio(): void {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function makePanner(ctx: AudioContext, x: number, y: number, z: number): PannerNode {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = 1.2;
  p.maxDistance = 30;
  p.rolloffFactor = 0.85;
  const t = ctx.currentTime;
  p.positionX.setValueAtTime(x, t);
  p.positionY.setValueAtTime(y, t);
  p.positionZ.setValueAtTime(z, t);
  p.connect(ctx.destination);
  return p;
}

/** Soft two-note chime coming from the exit's direction relative to the guest's ears. */
export function playExitChime(relPos: { x: number; z: number }, gainLevel = 0.24): void {
  const ctx = getCtx();
  if (!ctx) return;
  const panner = makePanner(ctx, relPos.x, 0, relPos.z);
  const now = ctx.currentTime;
  const notes = [523.25, 783.99]; // C5 -> G5
  notes.forEach((freq, idx) => {
    const start = now + idx * 0.16;
    const osc = ctx.createOscillator();
    const over = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, start);
    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.14, start);

    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gainLevel, start + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

    osc.connect(g);
    over.connect(overGain);
    overGain.connect(g);
    g.connect(panner);

    osc.start(start);
    over.start(start);
    osc.stop(start + 0.45);
    over.stop(start + 0.45);
  });
}

/** Wooden tick from a room door passed on the left or right. */
export function playDoorTick(relPos: { x: number; z: number }): void {
  const ctx = getCtx();
  if (!ctx) return;
  const panner = makePanner(ctx, relPos.x * 1.4, 0, relPos.z);
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(760, now);
  osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.28, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
  osc.connect(g);
  g.connect(panner);
  osc.start(now);
  osc.stop(now + 0.075);
}

/** Soft floor footstep alternating slightly left and right on each step. */
export function playFootstep(stepCount: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  const side = stepCount % 2 === 0 ? -0.22 : 0.22;
  const panner = makePanner(ctx, side, -0.9, -0.35);
  const now = ctx.currentTime;

  const bufferSize = Math.floor(ctx.sampleRate * 0.075);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    const env = Math.exp(-i / (bufferSize * 0.25));
    data[i] = (Math.random() * 2 - 1) * env;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(240, now);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.32, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

  src.connect(filter);
  filter.connect(g);
  g.connect(panner);
  src.start(now);
}

/** Low muffled thud straight ahead when walking into a wall. */
export function playWallThud(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const panner = makePanner(ctx, 0, 0, -0.75);
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(115, now);
  osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.36, now + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  osc.connect(g);
  g.connect(panner);
  osc.start(now);
  osc.stop(now + 0.2);
}

/** Plays the fire-exit chime on the guest's left or right (as if facing the corridor from their door). */
export function playFireExitChime(side: 'left' | 'right'): void {
  playExitChime(fireChimePos(side), 0.26);
}
