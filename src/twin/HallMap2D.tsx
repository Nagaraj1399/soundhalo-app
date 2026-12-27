import { DEFAULT_HALL, cellCoords, type Hall, type HallRoute } from '../shared/hall';

export interface HallMap2DProps {
  hall?: Hall;
  smoke: number[];
  closedExits?: string[];
  route?: HallRoute | null;
  highlightCell?: number | null;
  onCellToggle?: (cell: number) => void;
  /** Large high-contrast arrow styling for the DJ / big screen view */
  bigScreen?: boolean;
  className?: string;
}

export function HallMap2D({
  hall = DEFAULT_HALL,
  smoke,
  closedExits = [],
  route = null,
  highlightCell = null,
  onCellToggle,
  bigScreen = false,
  className = '',
}: HallMap2DProps) {
  const smokeSet = new Set(smoke);
  const closedSet = new Set(closedExits);
  const pathSet = new Set(route?.kind === 'go' ? route.path : []);
  const exitByCell = new Map(hall.exits.map((e) => [e.cell, e]));
  const tableByCell = new Map(hall.safePlaces.map((p) => [p.cell, p]));

  const cellSize = 44;
  const pad = 28;
  const width = hall.cols * cellSize + pad * 2;
  const height = hall.rows * cellSize + pad * 2;

  const cellCenter = (cell: number) => {
    const { col, row } = cellCoords(cell, hall.cols);
    return { x: pad + col * cellSize + cellSize / 2, y: pad + row * cellSize + cellSize / 2 };
  };

  return (
    <div
      className={`w-full overflow-hidden rounded-xl border border-line bg-[#111412] p-3 ${
        bigScreen ? 'flex h-full items-center justify-center' : ''
      } ${className}`}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${hall.name} floor map showing stage, bar, exits, and smoke`}
        className={bigScreen ? 'h-full max-h-full w-full select-none' : 'h-auto w-full select-none'}
      >
        {/* Outer club perimeter */}
        <rect
          x={pad - 3}
          y={pad - 3}
          width={hall.cols * cellSize + 6}
          height={hall.rows * cellSize + 6}
          rx={6}
          fill="#171d19"
          stroke="#4b5850"
          strokeWidth={2.5}
        />

        {/* Grid cells */}
        {hall.cells.map((kind, idx) => {
          const { col, row } = cellCoords(idx, hall.cols);
          const x = pad + col * cellSize;
          const y = pad + row * cellSize;
          const isSmoky = smokeSet.has(idx);
          const isPath = pathSet.has(idx);
          const table = tableByCell.get(idx);
          const clickable = Boolean(onCellToggle && kind !== 'wall');

          let fill = '#1d2420';
          if (kind === 'stage') fill = '#2b2438';
          else if (kind === 'bar') fill = '#36281f';
          else if (kind === 'wall') fill = '#262928';
          else if (col >= 2 && col <= 7 && row >= 1 && row <= 4) fill = '#222b25';

          if (isPath && !isSmoky) fill = '#1f3b24';
          if (isSmoky) fill = '#5c2b17';

          return (
            <g
              key={idx}
              onClick={clickable ? () => onCellToggle?.(idx) : undefined}
              className={clickable ? 'cursor-pointer' : undefined}
            >
              <rect
                x={x + 1}
                y={y + 1}
                width={cellSize - 2}
                height={cellSize - 2}
                rx={3}
                fill={fill}
                stroke={isSmoky ? '#f59e0b' : highlightCell === idx ? '#86efac' : '#2f3a34'}
                strokeWidth={isSmoky || highlightCell === idx ? 2 : 1}
              />
              {isSmoky && (
                <>
                  <circle cx={x + cellSize / 2} cy={y + cellSize / 2} r={11} fill="#ea580c" opacity={0.75} />
                  <text
                    x={x + cellSize / 2}
                    y={y + cellSize / 2 + 4}
                    textAnchor="middle"
                    fill="#fff7ed"
                    fontSize={10}
                    fontWeight={700}
                  >
                    SMOKE
                  </text>
                </>
              )}
              {!isSmoky && table && !bigScreen && (
                <text
                  x={x + cellSize / 2}
                  y={y + cellSize / 2 + 4}
                  textAnchor="middle"
                  fill={highlightCell === idx ? '#bbf7d0' : '#9aa8a0'}
                  fontSize={10}
                  fontWeight={600}
                >
                  {table.id}
                </text>
              )}
            </g>
          );
        })}

        {/* Stage & Bar labels */}
        <text
          x={pad + 5 * cellSize}
          y={pad + cellSize * 0.58}
          textAnchor="middle"
          fill="#d8ccf2"
          fontSize={13}
          fontWeight={700}
          letterSpacing={2}
        >
          STAGE / DJ
        </text>
        <text
          x={pad + 4.5 * cellSize}
          y={pad + 6 * cellSize + cellSize * 0.58}
          textAnchor="middle"
          fill="#e7c6a4"
          fontSize={13}
          fontWeight={700}
          letterSpacing={2}
        >
          BAR
        </text>

        {/* Store room — No way out */}
        {(() => {
          const { col, row } = cellCoords(hall.blockedDoor.wallCell, hall.cols);
          const x = pad + col * cellSize;
          const y = pad + row * cellSize;
          return (
            <g>
              <rect
                x={x + 2}
                y={y + 2}
                width={cellSize - 4}
                height={cellSize - 4}
                rx={3}
                fill="#451a1a"
                stroke="#ef4444"
                strokeWidth={1.8}
              />
              <text
                x={x + cellSize / 2}
                y={y + cellSize / 2 - 2}
                textAnchor="middle"
                fill="#fecaca"
                fontSize={8}
                fontWeight={800}
              >
                NO WAY
              </text>
              <text
                x={x + cellSize / 2}
                y={y + cellSize / 2 + 9}
                textAnchor="middle"
                fill="#fecaca"
                fontSize={8}
                fontWeight={800}
              >
                OUT
              </text>
            </g>
          );
        })()}

        {/* Active route polyline */}
        {route?.kind === 'go' && route.path.length >= 2 && (
          <polyline
            points={route.path
              .map((c) => {
                const p = cellCenter(c);
                return `${p.x},${p.y}`;
              })
              .join(' ')}
            fill="none"
            stroke="#52e048"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Exits with directional arrows */}
        {hall.exits.map((exit) => {
          const p = cellCenter(exit.cell);
          const blocked = closedSet.has(exit.id) || smokeSet.has(exit.cell);
          const color = blocked ? '#ef4444' : '#32c847';
          const textCol = blocked ? '#fecaca' : '#ecfdf3';

          let ax = p.x;
          let ay = p.y;
          let arrow = '→';
          if (exit.side === 'east') {
            ax = p.x + cellSize * 0.56;
            arrow = '→';
          } else if (exit.side === 'west') {
            ax = p.x - cellSize * 0.56;
            arrow = '←';
          } else if (exit.side === 'south') {
            ay = p.y + cellSize * 0.56;
            arrow = '↓';
          } else {
            ay = p.y - cellSize * 0.56;
            arrow = '↑';
          }

          return (
            <g key={exit.id}>
              <circle
                cx={p.x}
                cy={p.y}
                r={bigScreen ? 17 : 13}
                fill={blocked ? '#7f1d1d' : '#14532d'}
                stroke={color}
                strokeWidth={bigScreen ? 3 : 2.2}
              />
              <text
                x={p.x}
                y={p.y + (bigScreen ? 6 : 5)}
                textAnchor="middle"
                fill={textCol}
                fontSize={bigScreen ? 18 : 13}
                fontWeight={800}
              >
                {blocked ? '✕' : arrow}
              </text>
              <text
                x={exit.side === 'west' ? p.x + 22 : exit.side === 'east' ? p.x - 22 : ax}
                y={exit.side === 'south' ? p.y - 20 : ay - 16}
                textAnchor={exit.side === 'west' ? 'start' : exit.side === 'east' ? 'end' : 'middle'}
                fill={textCol}
                fontSize={bigScreen ? 12 : 10}
                fontWeight={700}
              >
                {exit.name}
              </text>
            </g>
          );
        })}

        {/* Highlight guest table marker */}
        {highlightCell !== null && !exitByCell.has(highlightCell) && (
          <circle
            cx={cellCenter(highlightCell).x}
            cy={cellCenter(highlightCell).y}
            r={7}
            fill="#f8fafc"
            stroke="#22c55e"
            strokeWidth={3}
          />
        )}
      </svg>
    </div>
  );
}
