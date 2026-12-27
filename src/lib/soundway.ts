import { fireChimePos } from '../shared/walk';

let sharedCtx: AudioContext | null = null;
let cachedWidebandNoise: AudioBuffer | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
    cachedWidebandNoise = null;
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/** Unlocks Web Audio on a user tap so HRTF and locating sounds can play reliably. */
export function unlockSpatialAudio(): void {
  const ctx = getCtx();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function getWidebandBurstBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedWidebandNoise && cachedWidebandNoise.sampleRate === ctx.sampleRate) {
    return cachedWidebandNoise;
  }
  const durSec = 0.095;
  const len = Math.max(1, Math.floor(ctx.sampleRate * durSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  const fade = Math.max(1, Math.floor(ctx.sampleRate * 0.008));

  // Deterministic pseudo-random white noise shaped with smooth onset/release
  let seed = 0x51a7f319;
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const white = (seed / 0x100000000) * 2 - 1;
    let env = 1;
    if (i < fade) env = i / fade;
    else if (i > len - fade) env = (len - i) / fade;
    data[i] = white * env;
  }
  cachedWidebandNoise = buf;
  return buf;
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

/**
 * Schedules three short wide-band locating noise bursts (200 Hz to 8 kHz) into `dest`.
 * Wide-band pulses give human ears both interaural time differences (low frequencies)
 * and head-shadow / pinna cues (high frequencies), making exit localization far clearer
 * than a narrow-band pure tone.
 */
function scheduleWidebandLocatingPulses(ctx: AudioContext, dest: AudioNode, gainLevel: number): void {
  const buf = getWidebandBurstBuffer(ctx);
  const now = ctx.currentTime;
  const offsets = [0, 0.145, 0.29];

  // Band-limit strictly to 200 Hz .. 8000 Hz using cascaded 2nd-order filters
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(200, now);
  hp.Q.setValueAtTime(0.707, now);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(8000, now);
  lp.Q.setValueAtTime(0.707, now);

  // Mild presence contour around 2.2 kHz where pinna directional cues are sharpest
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.setValueAtTime(2200, now);
  presence.Q.setValueAtTime(0.9, now);
  presence.gain.setValueAtTime(3.0, now);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(gainLevel, now);

  hp.connect(lp);
  lp.connect(presence);
  presence.connect(outGain);
  outGain.connect(dest);

  for (const offset of offsets) {
    const start = now + offset;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(hp);
    src.start(start);
  }
}

/**
 * Directional wide-band locating bursts (200 Hz to 8 kHz) panned with HRTF
 * from the exit's position relative to the listener's head.
 * Used by hotel Walk it by sound, hotel fire guidance, escape story, and club demo.
 */
export function playExitChime(relPos: { x: number; z: number }, gainLevel = 0.28): void {
  const ctx = getCtx();
  if (!ctx) return;
  const panner = makePanner(ctx, relPos.x, 0, relPos.z);
  scheduleWidebandLocatingPulses(ctx, panner, gainLevel);
}

/**
 * Loud non-panned wide-band locating bursts (200 Hz to 8 kHz) played directly
 * from a phone, tablet, or TV physically placed at an open club exit door.
 */
export function playExitBeaconBurst(gainLevel = 0.65): void {
  const ctx = getCtx();
  if (!ctx) return;
  scheduleWidebandLocatingPulses(ctx, ctx.destination, gainLevel);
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

/** Plays the wide-band fire-exit locating burst on the guest's left or right. */
export function playFireExitChime(side: 'left' | 'right'): void {
  playExitChime(fireChimePos(side), 0.3);
}
