import type { CrowdAgent } from '../shared/crowd';

/** What a camera computer would hand over: a box round each person, and how many stand in each part of the club. No faces. */
export type Seen = Record<number, { x: number; y: number; foot: number; out: boolean }>;
export const AREAS = ['Near stage', 'Dance floor', 'Tables', 'Bar'] as const;
export type Area = (typeof AREAS)[number];
const COLOR: Record<Area, string> = { 'Near stage': '#ff9ecb', 'Dance floor': '#7fd4ff', Tables: '#ffd479', Bar: '#c8a6ff' };
export const areaColor = (a: Area) => COLOR[a];
export function areaOf(x: number, z: number): Area {
  if (z > 3.2) return 'Bar';
  if (Math.abs(x) > 5.6) return 'Tables';
  return z < -1.6 ? 'Near stage' : 'Dance floor';
}
export function countAreas(agents: readonly CrowdAgent[]): Record<Area, number> {
  const n = { 'Near stage': 0, 'Dance floor': 0, Tables: 0, Bar: 0 };
  for (const a of agents) if (a.exitedAt === null) n[areaOf(a.x, a.z)]++;
  return n;
}
/** Corner marks round every person the cameras see. `upTo` lets the marks arrive one by one. */
export function drawSeen(cv: HTMLCanvasElement, pts: Seen, agents: readonly CrowdAgent[], upTo = 1, alpha = 1) {
  const w = cv.clientWidth; const h = cv.clientHeight; const k = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); }
  const c = cv.getContext('2d')!;
  c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, h); c.globalAlpha = alpha;
  c.lineWidth = Math.max(1.6, w / 720); c.lineJoin = 'round';
  agents.forEach((a, i) => {
    const p = pts[a.id];
    if (!p || p.out || i / agents.length > upTo) return;
    const y0 = p.y * h; const y1 = p.foot * h; const H = y1 - y0; const W = H * 0.42; const x0 = p.x * w - W / 2; const x1 = x0 + W; const L = H * 0.16;
    if (H < 6) return;
    c.strokeStyle = COLOR[areaOf(a.x, a.z)];
    c.beginPath();
    c.moveTo(x0, y0 + L); c.lineTo(x0, y0); c.lineTo(x0 + L, y0);
    c.moveTo(x1 - L, y0); c.lineTo(x1, y0); c.lineTo(x1, y0 + L);
    c.moveTo(x1, y1 - L); c.lineTo(x1, y1); c.lineTo(x1 - L, y1);
    c.moveTo(x0 + L, y1); c.lineTo(x0, y1); c.lineTo(x0, y1 - L);
    c.stroke();
  });
}
