import { Suspense, lazy } from 'react';
import type { ClubTwinProps } from './Club';
import { HallMap2D } from './HallMap2D';

const ClubScene = lazy(() => import('./Club'));

export function LazyClub(props: ClubTwinProps) {
  return (
    <Suspense
      fallback={
        <HallMap2D
          hall={props.hall}
          smoke={props.smoke}
          closedExits={props.closedExits}
          onCellToggle={props.onCellClick}
          className={props.className}
        />
      }
    >
      <ClubScene {...props} />
    </Suspense>
  );
}
