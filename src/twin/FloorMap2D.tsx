import {
  DEFAULT_LAYOUT,
  layoutColumns,
  zoneName,
  zones,
  type GuestStatus,
  type Layout,
  type Route,
  type Zone,
} from '../shared/building';

export interface TwinGuest {
  id: string;
  room: string;
  mode: 'see' | 'hear' | 'feel';
  noStairs?: boolean;
  status: GuestStatus;
  route?: Route | null;
  helper?: string | null;
}

export interface TwinWalker {
  x: number;
  z: number;
  facing: number;
}

export interface TwinProps {
  layout: Layout;
  smoke: Zone[];
  route: Route | null;
  guests?: TwinGuest[];
  selectedRoom?: string | null;
  onZone?: (zone: Zone) => void;
  autoplay?: boolean;
  walker?: TwinWalker | null;
  buildSeed?: number;
  /** Live drill camera switch: 'floor' shows whole floor, 'follow' tracks active guest. */
  cameraMode?: 'floor' | 'follow';
  /** Driven story playback time (seconds 0..34) for /?story page. */
  storyTime?: number | null;
  /** Story camera behavior: 'high' keeps high overview (Home hero), 'cinema' follows story beats (/?story). */
  storyCamera?: 'high' | 'cinema';
  /** Active hotel hazard ('fire' default, 'tsunami' shows blue upward stairs & rising water, 'earthquake' shakes softly). */
  hazard?: 'fire' | 'tsunami' | 'earthquake';
  /** True when an alert is active (even without smoke, such as tsunami or earthquake). */
  hazardActive?: boolean;
  className?: string;
}

const ORDER: Record<GuestStatus, number> = { no_answer: 0, alerted: 1, ready: 2, safe: 3 };

const MAP_GRID: Record<number, string> = {
  1: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(1,minmax(3.2rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  2: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(2,minmax(3.2rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  3: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(3,minmax(3.2rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  4: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(4,minmax(3.2rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  5: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(5,minmax(3.2rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  6: 'grid-cols-[minmax(0,1.3fr)_repeat(6,minmax(0,1.1fr))_minmax(0,1.3fr)]',
  7: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(7,minmax(3.1rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  8: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(8,minmax(3.1rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  9: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(9,minmax(3.1rem,1.1fr))_minmax(3.4rem,1.3fr)]',
  10: 'grid-cols-[minmax(3.4rem,1.3fr)_repeat(10,minmax(3.1rem,1.1fr))_minmax(3.4rem,1.3fr)]',
};

const STAIRS_B_COL: Record<number, string> = {
  1: 'col-start-3',
  2: 'col-start-4',
  3: 'col-start-5',
  4: 'col-start-6',
  5: 'col-start-7',
  6: 'col-start-8',
  7: 'col-start-9',
  8: 'col-start-10',
  9: 'col-start-11',
  10: 'col-start-12',
};

/** Accessible 2D floor map used for keyboard/screen-reader control and as WebGL fallback. */
export function FloorMap2D({
  layout = DEFAULT_LAYOUT,
  smoke,
  route,
  guests = [],
  selectedRoom = null,
  onZone,
  ariaHidden = false,
}: {
  layout?: Layout;
  smoke: Zone[];
  route?: Route | null;
  guests?: TwinGuest[];
  selectedRoom?: string | null;
  onZone?: (zone: Zone) => void;
  ariaHidden?: boolean;
}) {
  const cols = layoutColumns(layout);
  const allZones = zones(layout);
  const corridorZones = allZones.slice(1, -1);

  const onRoute = new Set<Zone>([
    ...(route?.kind === 'go' ? route.path : []),
    ...guests.filter((g) => g.status !== 'safe' && g.route?.kind === 'go').flatMap((g) => (g.route?.kind === 'go' ? g.route.path : [])),
  ]);

  const guestAt = (r: string) => guests.filter((g) => g.room === r).sort((a, b) => ORDER[a.status] - ORDER[b.status])[0];

  const tone = (s?: GuestStatus, selected?: boolean) =>
    s === 'no_answer'
      ? 'bg-[#8E1F19] text-white'
      : s === 'alerted'
        ? 'bg-[#F6D77A] text-[#2C2100]'
        : s === 'safe'
          ? 'bg-brand-500 text-white'
          : s === 'ready'
            ? 'bg-[#0F4887] text-white'
            : selected
              ? 'border-2 border-brand-500 bg-card'
              : 'border border-line bg-card';

  const roomBox = (r: string, key: string) => {
    if (!r) return <div key={key} aria-hidden="true" className="h-16 sm:h-20 rounded-xl border border-dashed border-line/60" />;
    const g = guestAt(r);
    return (
      <div key={key} className={`flex h-16 sm:h-20 flex-col items-center justify-center rounded-xl px-1 text-center font-semibold ${tone(g?.status, r === selectedRoom)}`}>
        <span className="max-w-full truncate">{r}</span>
        {g && <span className="text-xs sm:text-sm">{g.mode === 'feel' ? 'Deafblind' : g.mode === 'hear' ? 'Blind' : 'Deaf'}</span>}
      </div>
    );
  };

  const zoneBox = (z: Zone, cls = '') => {
    const s = smoke.includes(z);
    const look = s
      ? 'bg-amber-700/80 text-white'
      : onRoute.has(z)
        ? 'bg-brand-300 text-slate-950'
        : 'border border-line bg-card';
    if (!onZone) {
      return (
        <div key={z} className={`flex items-center justify-center rounded-xl px-1 text-center font-semibold ${look} ${cls}`}>
          {s ? 'Smoke' : z === 'A' || z === 'B' ? `Stairs ${z}` : ''}
        </div>
      );
    }
    return (
      <button
        key={z}
        type="button"
        aria-pressed={s}
        aria-label={`${zoneName(z)}, ${s ? 'smoke' : 'clear'}`}
        onClick={() => onZone(z)}
        className={`flex cursor-pointer items-center justify-center rounded-xl px-1 text-center font-semibold ${look} ${cls}`}
      >
        {s ? 'Smoke' : z === 'A' || z === 'B' ? `Stairs ${z}` : ''}
      </button>
    );
  };

  return (
    <div className="overflow-x-auto pb-1" aria-hidden={ariaHidden || undefined}>
      <section aria-label={ariaHidden ? undefined : 'Floor map'} className={`grid ${MAP_GRID[cols] ?? MAP_GRID[6]} gap-1 text-xs sm:gap-2 sm:text-base`}>
        {zoneBox('A', 'row-span-3')}
        {layout.top.map((r, i) => roomBox(r, `top-${i}`))}
        {zoneBox('B', `${STAIRS_B_COL[cols] ?? STAIRS_B_COL[6]} row-span-3 row-start-1`)}
        {corridorZones.map((z) => zoneBox(z, 'h-14 sm:h-16'))}
        {layout.bottom.map((r, i) => roomBox(r, `bot-${i}`))}
      </section>
    </div>
  );
}
