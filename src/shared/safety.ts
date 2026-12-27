/** The guest's own way out, saved on this phone before anything goes wrong. */
export interface SafetyPlan {
  /** "hear" speaks every step for a blind guest, "see" shows it for a deaf guest. */
  mode: 'see' | 'hear';
  place: string;
  route: string[];
  contactName: string;
  contactPhone: string;
}

export const CHECK_SECONDS = 60;
export const MAX_STEPS = 8;
export const EMPTY_PLAN: SafetyPlan = { mode: 'see', place: '', route: [], contactName: '', contactPhone: '' };
const KEY = 'soundhalo.safety-plan';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function cleanPlan(v: unknown): SafetyPlan {
  const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const phone = text(p.contactPhone, 20).replace(/[^\d+]/g, '');
  return {
    mode: p.mode === 'hear' ? 'hear' : 'see',
    place: text(p.place, 80),
    route: (Array.isArray(p.route) ? p.route : []).map((s) => text(s, 90)).filter(Boolean).slice(0, MAX_STEPS),
    contactName: text(p.contactName, 40),
    contactPhone: /^\+?\d{8,15}$/.test(phone) ? phone : '',
  };
}

/** One step per line, or steps joined by commas, "then", or full stops when dictated. */
export const splitRoute = (s: string): string[] =>
  s.split(/\n|,|\.\s|\bthen\b/i).map((x) => x.replace(/^\s*(and\s+)?|[.\s]+$/gi, '')).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).slice(0, MAX_STEPS);

export function spokenAlarm(plan: SafetyPlan): string {
  const way = plan.route.length
    ? `Your way out. ${plan.route.map((s, i) => `${i + 1}. ${s}.`).join(' ')} If you meet smoke or heat, turn back.`
    : 'No way out is saved. Leave with other people or call 112.';
  return `Fire alarm sound heard. Do not use the lift. ${way}`;
}

export const helpMessage = (plan: SafetyPlan): string => {
  const who = plan.mode === 'hear' ? 'The guest is blind.' : 'The guest is deaf and may not hear you.';
  return `SoundHalo: a fire alarm sound was heard and the guest has not said they are safe. ${who}${plan.place ? ` Place: ${plan.place}.` : ''} Call the hotel and 112 now.`;
};

export function loadPlan(): SafetyPlan {
  try {
    return cleanPlan(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return EMPTY_PLAN;
  }
}
export function savePlan(p: SafetyPlan): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(cleanPlan(p)));
    return true;
  } catch {
    return false;
  }
}
