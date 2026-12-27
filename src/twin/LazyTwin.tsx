import { Suspense, lazy } from 'react';
import { FloorMap2D, type TwinProps } from './FloorMap2D';

const Twin = lazy(() => import('./Twin'));

/** React.lazy wrapper around the Three.js 3D hotel with an accessible 2D fallback while loading. */
export function LazyTwin(props: TwinProps) {
  return (
    <Suspense
      fallback={
        <div className={`flex flex-col justify-center rounded-xl bg-[#111412] p-3 ${props.className ?? 'h-64 sm:h-80'}`} aria-hidden="true">
          <FloorMap2D
            layout={props.layout}
            smoke={props.smoke}
            route={props.route}
            guests={props.guests}
            selectedRoom={props.selectedRoom}
            ariaHidden
          />
        </div>
      }
    >
      <Twin {...props} />
    </Suspense>
  );
}
