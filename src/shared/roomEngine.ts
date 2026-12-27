/** Pure logic for Halo Rooms: label mapping, confirmation, cooldown, taught sounds. */

export type RoomSoundId = 'fire' | 'door' | 'custom';

export interface RoomSound {
  id: RoomSoundId;
  title: string;
  action: string;
  color: string;
  vibrate: number[];
  threshold: number;
  /** Consecutive windows needed before alerting. Short sounds need only one. */
  confirm: number;
  cooldownMs: number;
  labels: string[];
}

export const ROOM_SOUNDS: Record<RoomSoundId, RoomSound> = {
  fire: {
    id: 'fire',
    title: 'Fire alarm',
    action: 'Leave the room now and check with your host.',
    color: '#C62828',
    vibrate: [600, 150, 600, 150, 600, 150, 900],
    threshold: 0.35,
    confirm: 3,
    cooldownMs: 5000,
    labels: ['Smoke detector, smoke alarm', 'Fire alarm', 'Siren', 'Civil defense siren'],
  },
  door: {
    id: 'door',
    title: 'Someone at the door',
    action: 'A knock or doorbell was heard. Check your door.',
    color: '#1565C0',
    vibrate: [200, 120, 200],
    threshold: 0.33,
    confirm: 1,
    cooldownMs: 10000,
    labels: ['Knock', 'Doorbell', 'Ding-dong'],
  },
  custom: {
    id: 'custom',
    title: 'Taught sound',
    action: 'A sound your host taught this room was heard.',
    color: '#00695C',
    vibrate: [250, 120, 250, 120, 250],
    threshold: 0.9,
    confirm: 1,
    cooldownMs: 10000,
    labels: [],
  },
};

export interface LabelScore {
  label: string;
  score: number;
}

export interface Detection {
  sound: RoomSoundId;
  label: string;
  confidence: number;
}

/** Best room sound in one window. Fire wins ties because missing it costs most. */
export function pickDetection(scores: LabelScore[]): Detection | null {
  let best: Detection | null = null;
  for (const s of Object.values(ROOM_SOUNDS)) {
    if (s.labels.length === 0) continue;
    for (const { label, score } of scores) {
      if (!s.labels.includes(label) || score < s.threshold) continue;
      if (s.id === 'fire' && best?.sound !== 'fire') {
        best = { sound: s.id, label, confidence: score };
      } else if (best?.sound !== 'fire' || s.id === 'fire') {
        if (!best || score > best.confidence) best = { sound: s.id, label, confidence: score };
      }
    }
  }
  return best;
}

/** Turns per-window detections into alerts, with confirmation and cooldown. */
export class AlertGate {
  private streak = new Map<string, number>();
  private last = new Map<string, number>();

  push(d: (Detection & { name?: string }) | null, now: number): boolean {
    const key = d ? `${d.sound}:${d.name ?? ''}` : '';
    for (const k of [...this.streak.keys()]) if (k !== key) this.streak.delete(k);
    if (!d) return false;
    const n = (this.streak.get(key) ?? 0) + 1;
    this.streak.set(key, n);
    const rule = ROOM_SOUNDS[d.sound];
    if (n < rule.confirm) return false;
    const last = this.last.get(key);
    if (last !== undefined && now - last < rule.cooldownMs) return false;
    this.last.set(key, now);
    return true;
  }
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface TaughtSound {
  name: string;
  samples: number[][];
  threshold: number;
}

export const TEACH_SAMPLES = 5;

/**
 * Builds a taught sound. The match threshold comes from how alike the samples are,
 * so inconsistent samples are rejected instead of producing a noisy detector.
 */
export function teach(name: string, samples: number[][]): TaughtSound {
  if (samples.length < TEACH_SAMPLES) throw new Error(`Record ${TEACH_SAMPLES} samples first.`);
  let min = 1;
  for (let i = 0; i < samples.length; i++) {
    let nearest = 0;
    for (let j = 0; j < samples.length; j++) {
      if (i !== j) nearest = Math.max(nearest, cosine(samples[i], samples[j]));
    }
    min = Math.min(min, nearest);
  }
  if (min < 0.8) {
    throw new Error('Those samples sound too different. Record the same sound again, close to the phone.');
  }
  return { name: name.trim().slice(0, 40) || 'Taught sound', samples, threshold: Math.max(0.85, min - 0.04) };
}

export function matchTaught(
  features: ArrayLike<number>,
  taught: TaughtSound[]
): (Detection & { name: string }) | null {
  let best: (Detection & { name: string }) | null = null;
  for (const t of taught) {
    const sim = Math.max(...t.samples.map((s) => cosine(features, s)));
    if (sim >= t.threshold && (!best || sim > best.confidence)) {
      best = { sound: 'custom', label: t.name, name: t.name, confidence: sim };
    }
  }
  return best;
}

export const HEARTBEAT_MS = 5000;
export const LISTENER_TIMEOUT_MS = 15000;

export type ListenerState = 'online' | 'offline' | 'never' | 'paused';

export const MAX_NIGHTS = 30;

export interface RoomAlert {
  id: string;
  sound: RoomSoundId;
  name: string | null;
  confidence: number;
  test: boolean;
  at: number;
  ackAt: number | null;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  listener: ListenerState;
  receivers: number;
  /** The room closes by itself at checkout. */
  expiresAt: number;
  alerts: RoomAlert[];
}
