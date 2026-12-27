import {
  DEFAULT_LAYOUT,
  findRoute,
  routeSteps,
  spokenRoute,
  type ExitId,
  type Lang,
  type Layout,
  type Route,
  type RouteOptions,
  type Zone,
} from './building';

export type Hazard = 'fire' | 'tsunami' | 'earthquake';

export type TsunamiPlan =
  | { kind: 'upper_floor'; floor: string }
  | { kind: 'high_ground'; place: string };

export const HAZARDS: readonly Hazard[] = ['fire', 'tsunami', 'earthquake'] as const;
export const QUAKE_HOLD_MS = 45_000;
export const MAX_TSUNAMI_FLOOR_CHARS = 12;
export const MAX_TSUNAMI_PLACE_CHARS = 80;

export function isHazard(v: unknown): v is Hazard {
  return v === 'fire' || v === 'tsunami' || v === 'earthquake';
}

export function validateTsunamiPlan(
  raw: unknown,
): { ok: true; plan: TsunamiPlan | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: true, plan: null };
  }
  if (typeof raw !== 'object') {
    return { ok: false, error: 'Invalid tsunami safe place.' };
  }
  const obj = raw as { kind?: unknown; floor?: unknown; place?: unknown };
  if (obj.kind === 'upper_floor') {
    const floor = typeof obj.floor === 'string' ? obj.floor.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (!floor || floor.length > MAX_TSUNAMI_FLOOR_CHARS) {
      return { ok: false, error: 'Enter an upper floor number (for example 5).' };
    }
    return { ok: true, plan: { kind: 'upper_floor', floor } };
  }
  if (obj.kind === 'high_ground') {
    const place = typeof obj.place === 'string' ? obj.place.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (!place || place.length > MAX_TSUNAMI_PLACE_CHARS) {
      return { ok: false, error: 'Enter a short description of the high ground.' };
    }
    return { ok: true, plan: { kind: 'high_ground', place } };
  }
  return { ok: false, error: 'Choose Upper floor or High ground.' };
}

export interface HazardInstruction {
  hazard: Hazard;
  phase: 'evacuate' | 'stay' | 'quake_hold';
  heading: string;
  banner: string;
  steps: string[];
  spoken: string;
  route: Route;
  /** True when guests must walk UP the stairs (tsunami upper floor). */
  goingUp: boolean;
  /** Remaining seconds of the 45-second earthquake drop/cover/hold phase (0 otherwise). */
  holdSecondsLeft: number;
}

const TSUNAMI_STAY_NO_STAIRS_EN = [
  'Stay at your door',
  'Do not use the lift',
  'Staff are coming to help you',
];

const TSUNAMI_STAY_NO_STAIRS_HI = [
  'अपने दरवाज़े पर रुकें',
  'लिफ़्ट का इस्तेमाल न करें',
  'स्टाफ़ आपकी मदद के लिए आ रहा है',
];

const TSUNAMI_STAY_BLOCKED_EN = [
  'Corridor is blocked by smoke',
  'Stay at your door',
  'Staff are coming to help you',
];

const TSUNAMI_STAY_BLOCKED_HI = [
  'गलियारे में धुआँ है',
  'अपने दरवाज़े पर रुकें',
  'स्टाफ़ आपकी मदद के लिए आ रहा है',
];

const QUAKE_HOLD_EN = ['Drop', 'Cover your head', 'Hold on until the shaking stops'];
const QUAKE_HOLD_HI = ['नीचे झुकें', 'अपना सिर ढकें', 'हिलना रुकने तक पकड़े रहें'];

/**
 * Computes the route for a room under the active hazard.
 * - Fire: identical to findRoute (unchanged).
 * - Tsunami: guests who cannot use stairs stay at their door (first free staff member assigned);
 *   others use the same BFS route engine to the nearest smoke-free stairs.
 * - Earthquake: uses the ordinary fire/stairs route engine (never the lift).
 */
export function hazardRoute(
  hazard: Hazard,
  room: string,
  smoke: Iterable<Zone>,
  layout: Layout = DEFAULT_LAYOUT,
  opts?: RouteOptions & { tsunamiPlan?: TsunamiPlan | null },
): Route {
  if (hazard === 'fire') {
    return findRoute(room, smoke, layout, opts);
  }
  if (hazard === 'tsunami') {
    if (opts?.noStairs) {
      return { kind: 'stay', steps: TSUNAMI_STAY_NO_STAIRS_EN };
    }
    const base = findRoute(room, smoke, layout);
    if (base.kind === 'stay') {
      return { kind: 'stay', steps: TSUNAMI_STAY_BLOCKED_EN };
    }
    const plan = opts?.tsunamiPlan ?? null;
    const doorStep = base.doors > 0 ? [`Pass ${base.doors} ${base.doors === 1 ? 'door' : 'doors'}`] : [];
    const endStep =
      plan?.kind === 'upper_floor'
        ? `Go up to floor ${plan.floor}`
        : plan?.kind === 'high_ground'
          ? `Staff will lead you to ${plan.place}`
          : 'Go to the safe place';
    return {
      ...base,
      steps: [
        `Turn ${base.side} from your door`,
        ...doorStep,
        `Stairs ${base.exit}`,
        endStep,
      ],
    };
  }
  // Earthquake uses the ordinary way out by stairs once shaking stops.
  return findRoute(room, smoke, layout, opts);
}

/**
 * Builds complete fixed-sentence instructions (heading, banner, steps, spoken text) in English or Hindi
 * for Fire, Tsunami, or Earthquake. No translation service is needed during an emergency.
 */
export function describeHazard(params: {
  hazard: Hazard;
  route: Route;
  lang: Lang;
  changed?: boolean;
  noStairs?: boolean;
  tsunamiPlan?: TsunamiPlan | null;
  elapsedMs?: number;
}): HazardInstruction {
  const { hazard, route, lang, changed = false, noStairs = false, tsunamiPlan = null, elapsedMs = 0 } = params;

  if (hazard === 'fire') {
    const steps = routeSteps(route, lang);
    return {
      hazard: 'fire',
      phase: route.kind === 'go' ? 'evacuate' : 'stay',
      heading:
        route.kind === 'go'
          ? lang === 'hi'
            ? 'अभी बाहर निकलें'
            : 'Leave now'
          : lang === 'hi'
            ? 'कमरे में ही रहें'
            : 'Stay inside',
      banner:
        route.kind === 'go'
          ? lang === 'hi'
            ? 'आग लगी है। लिफ़्ट का इस्तेमाल न करें।'
            : 'Fire. Do not use the lift.'
          : lang === 'hi'
            ? 'बाहर जाने का कोई सुरक्षित रास्ता नहीं है।'
            : 'There is no clear way out.',
      steps,
      spoken: spokenRoute(route, changed, lang),
      route,
      goingUp: false,
      holdSecondsLeft: 0,
    };
  }

  if (hazard === 'tsunami') {
    const upperFloor = tsunamiPlan?.kind === 'upper_floor' ? tsunamiPlan.floor : null;
    const highGround = tsunamiPlan?.kind === 'high_ground' ? tsunamiPlan.place : null;

    if (route.kind === 'stay') {
      const steps =
        noStairs
          ? lang === 'hi'
            ? TSUNAMI_STAY_NO_STAIRS_HI
            : TSUNAMI_STAY_NO_STAIRS_EN
          : lang === 'hi'
            ? TSUNAMI_STAY_BLOCKED_HI
            : TSUNAMI_STAY_BLOCKED_EN;
      const heading = lang === 'hi' ? 'दरवाज़े पर रुकें' : 'Stay at your door';
      const banner = lang === 'hi' ? 'सुनामी की चेतावनी। स्टाफ़ आ रहा है।' : 'Tsunami warning. Staff are coming.';
      const spoken =
        lang === 'hi'
          ? `सुनामी की चेतावनी। ${steps.join('। ')}।`
          : `Tsunami warning. ${steps.join('. ')}.`;
      return {
        hazard: 'tsunami',
        phase: 'stay',
        heading,
        banner,
        steps,
        spoken,
        route,
        goingUp: false,
        holdSecondsLeft: 0,
      };
    }

    const doorsEn = route.doors > 0 ? [`Pass ${route.doors} ${route.doors === 1 ? 'door' : 'doors'}`] : [];
    const doorsHi = route.doors > 0 ? [`${route.doors} ${route.doors === 1 ? 'दरवाज़ा' : 'दरवाज़े'} पार करें`] : [];

    if (upperFloor) {
      const stepsEn = [
        `Turn ${route.side} from your door`,
        ...doorsEn,
        `Stairs ${route.exit}`,
        `Go up to floor ${upperFloor}`,
      ];
      const stepsHi = [
        `दरवाज़े से निकलकर ${route.side === 'left' ? 'बाएँ' : 'दाएँ'} मुड़ें`,
        ...doorsHi,
        `सीढ़ी ${route.exit}`,
        `मंज़िल ${upperFloor} पर ऊपर जाएँ`,
      ];
      const steps = lang === 'hi' ? stepsHi : stepsEn;
      const prefix = changed
        ? lang === 'hi'
          ? 'रुकिए। रास्ता बदल गया है। सुनामी की चेतावनी। ऊपर जाएँ, नीचे नहीं।'
          : 'Stop. The way has changed. Tsunami warning. Go up, not down.'
        : lang === 'hi'
          ? 'सुनामी की चेतावनी। ऊपर जाएँ, नीचे नहीं।'
          : 'Tsunami warning. Go up, not down.';
      const spoken =
        lang === 'hi'
          ? `${prefix} ${stepsHi.join('। ')}।`
          : `${prefix} ${stepsEn.join('. ')}.`;
      return {
        hazard: 'tsunami',
        phase: 'evacuate',
        heading: lang === 'hi' ? 'ऊपर जाएँ, नीचे नहीं' : 'Go up, not down',
        banner: lang === 'hi' ? `सुनामी की चेतावनी। मंज़िल ${upperFloor} पर जाएँ।` : `Tsunami warning. Go up to floor ${upperFloor}.`,
        steps,
        spoken,
        route,
        goingUp: true,
        holdSecondsLeft: 0,
      };
    }

    // High ground
    const targetText = highGround ?? 'high ground';
    const stepsEn = [
      `Turn ${route.side} from your door`,
      ...doorsEn,
      `Stairs ${route.exit}`,
      `Staff will lead you to ${targetText}`,
    ];
    const stepsHi = [
      `दरवाज़े से निकलकर ${route.side === 'left' ? 'बाएँ' : 'दाएँ'} मुड़ें`,
      ...doorsHi,
      `सीढ़ी ${route.exit}`,
      `स्टाफ़ आपको ${targetText} ले जाएगा`,
    ];
    const steps = lang === 'hi' ? stepsHi : stepsEn;
    const prefix = changed
      ? lang === 'hi'
        ? 'रुकिए। रास्ता बदल गया है। सुनामी की चेतावनी। सीढ़ी से जाएँ, लिफ़्ट नहीं।'
        : 'Stop. The way has changed. Tsunami warning. Go to the stairs. Do not use the lift.'
      : lang === 'hi'
        ? 'सुनामी की चेतावनी। सीढ़ी से जाएँ, लिफ़्ट नहीं।'
        : 'Tsunami warning. Go to the stairs. Do not use the lift.';
    const spoken =
      lang === 'hi'
        ? `${prefix} ${stepsHi.join('। ')}।`
        : `${prefix} ${stepsEn.join('. ')}.`;
    return {
      hazard: 'tsunami',
      phase: 'evacuate',
      heading: lang === 'hi' ? 'ऊँची जगह जाएँ' : 'Go to high ground',
      banner: lang === 'hi' ? 'सुनामी की चेतावनी। लिफ़्ट का इस्तेमाल न करें।' : 'Tsunami warning. Do not use the lift.',
      steps,
      spoken,
      route,
      goingUp: false,
      holdSecondsLeft: 0,
    };
  }

  // Earthquake
  const clampedElapsed = Math.max(0, elapsedMs);
  if (clampedElapsed < QUAKE_HOLD_MS) {
    const holdSecondsLeft = Math.max(1, Math.ceil((QUAKE_HOLD_MS - clampedElapsed) / 1000));
    const steps = lang === 'hi' ? QUAKE_HOLD_HI : QUAKE_HOLD_EN;
    return {
      hazard: 'earthquake',
      phase: 'quake_hold',
      heading: lang === 'hi' ? 'झुकें। सिर ढकें। पकड़े रहें।' : 'Drop. Cover. Hold on.',
      banner:
        lang === 'hi'
          ? 'भूकंप। हिलना रुकने तक पकड़े रहें।'
          : 'Drop. Cover your head. Hold on until the shaking stops.',
      steps,
      spoken:
        lang === 'hi'
          ? 'भूकंप। नीचे झुकें। अपना सिर ढकें। हिलना रुकने तक पकड़े रहें।'
          : 'Drop. Cover your head. Hold on until the shaking stops.',
      route,
      goingUp: false,
      holdSecondsLeft,
    };
  }

  // After 45 seconds: ordinary way out by stairs, never the lift
  const steps = routeSteps(route, lang);
  if (route.kind === 'stay') {
    const spoken =
      lang === 'hi'
        ? `हिलना रुक गया है। बाहर जाने का रास्ता बंद है। ${steps.join('। ')}।`
        : `Shaking stopped. There is no clear way out. ${steps.join('. ')}.`;
    return {
      hazard: 'earthquake',
      phase: 'stay',
      heading: lang === 'hi' ? 'कमरे में ही रहें' : 'Stay inside',
      banner: lang === 'hi' ? 'लिफ़्ट का इस्तेमाल न करें।' : 'Do not use the lift.',
      steps,
      spoken,
      route,
      goingUp: false,
      holdSecondsLeft: 0,
    };
  }

  const prefix = changed
    ? lang === 'hi'
      ? 'रुकिए। रास्ता बदल गया है। सीढ़ी से बाहर निकलें। लिफ़्ट का इस्तेमाल न करें।'
      : 'Stop. The way has changed. Leave by the stairs. Do not use the lift.'
    : lang === 'hi'
      ? 'हिलना रुक गया है। सीढ़ी से बाहर निकलें। लिफ़्ट का इस्तेमाल न करें।'
      : 'Shaking stopped. Leave by the stairs. Do not use the lift.';
  const spoken =
    lang === 'hi'
      ? `${prefix} ${steps.join('। ')}।`
      : `${prefix} ${steps.map((s) => (s.endsWith('.') ? s : `${s}.`)).join(' ')}`;

  return {
    hazard: 'earthquake',
    phase: 'evacuate',
    heading: lang === 'hi' ? 'सीढ़ी से बाहर निकलें' : 'Leave by the stairs',
    banner: lang === 'hi' ? 'भूकंप के बाद। लिफ़्ट का इस्तेमाल न करें।' : 'After shaking stops. Never use the lift.',
    steps,
    spoken,
    route,
    goingUp: false,
    holdSecondsLeft: 0,
  };
}

export function hazardLabel(hazard: Hazard, lang: Lang = 'en'): string {
  if (lang === 'hi') {
    return hazard === 'tsunami' ? 'सुनामी' : hazard === 'earthquake' ? 'भूकंप' : 'आग';
  }
  return hazard === 'tsunami' ? 'Tsunami' : hazard === 'earthquake' ? 'Earthquake' : 'Fire';
}

export const DEFAULT_REFUGES: readonly ExitId[] = [];

export const INDIAN_STATES = [
  'Goa',
  'Andhra Pradesh',
  'Andaman and Nicobar Islands',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;
