import { NET } from './mindNet';

/**
 * The smallest AI in a door box. It understands what somebody shouts, in English, Hindi and Tamil,
 * with no network and almost no battery. The bigger models (Gemini Nano, Gemma 4) give the same kind of answer.
 */
export const HEARD = ['shut', 'smoke', 'help', 'clear', 'other'] as const;
/** shut: the door does not open or is blocked. smoke: smoke or fire here. help: somebody cannot get out. clear: the way is open. */
export type Heard = (typeof HEARD)[number];
export const DIM = 2048;
export const HIDDEN = 16;

/** Letters and words of a sentence as a short list of numbers. Works for any script. */
export function look(text: string): Map<number, number> {
  const t = ` ${text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}']+/gu, ' ').trim()} `;
  const out = new Map<number, number>();
  const add = (s: string, w: number) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    out.set(h % DIM, (out.get(h % DIM) ?? 0) + w);
  };
  for (let n = 3; n <= 5; n++) for (let i = 0; i + n <= t.length; i++) add(t.slice(i, i + n), 1);
  const words = t.trim().split(' ');
  words.forEach((w, i) => { add(`w:${w}`, 2); if (i) add(`w:${words[i - 1]} ${w}`, 2); });
  const len = Math.sqrt([...out.values()].reduce((a, v) => a + v * v, 0)) || 1;
  for (const [k, v] of out) out.set(k, v / len);
  return out;
}
export interface Net { a: Float32Array; ab: Float32Array; b: Float32Array; bb: Float32Array }
export function think(net: Net, x: Map<number, number>): { hidden: number[]; p: number[] } {
  const hidden = Array.from({ length: HIDDEN }, (_, h) => { let s = net.ab[h]; for (const [k, v] of x) s += net.a[k * HIDDEN + h] * v; return Math.tanh(s); });
  const z = HEARD.map((_, c) => hidden.reduce((s, v, h) => s + net.b[h * HEARD.length + c] * v, net.bb[c]));
  const top = Math.max(...z); const e = z.map((v) => Math.exp(v - top)); const sum = e.reduce((a, v) => a + v, 0);
  return { hidden, p: e.map((v) => v / sum) };
}
let net: Net | null = null;
function unpack(): Net {
  const read = (s: string, scale: number) => { const raw = atob(s); return Float32Array.from({ length: raw.length }, (_, i) => ((raw.charCodeAt(i) << 24) >> 24) * scale); };
  return { a: read(NET.a, NET.sa), ab: read(NET.ab, NET.sab), b: read(NET.b, NET.sb), bb: read(NET.bb, NET.sbb) };
}
/** What was said, and how sure the small net is. Unsure means "other", and the box changes nothing. */
export function understand(text: string): { heard: Heard; sure: number } {
  net ??= unpack();
  const { p } = think(net, look(text)); const i = p.indexOf(Math.max(...p));
  return { heard: text.trim() && p[i] >= 0.6 ? HEARD[i] : 'other', sure: p[i] };
}

export type Sign = 'come' | 'away';
export interface DoorFacts { deadEnd: boolean; smoke: boolean; shut: boolean }
/**
 * The limit on every AI in the box, big or small: it can close a door, it can never open one.
 * A sensor decides when a door is green. Words can only make a box more careful.
 */
export function signFor(sensor: DoorFacts, reports: readonly Heard[]): Sign {
  const bad = sensor.deadEnd || sensor.smoke || sensor.shut || reports.includes('shut') || reports.includes('smoke');
  return bad ? 'away' : 'come';
}
