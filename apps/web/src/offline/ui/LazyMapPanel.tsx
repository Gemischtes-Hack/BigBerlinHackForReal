import { lazy, Suspense, type ComponentProps } from 'react';
import { MapGuard } from '../../map/MapGuard.tsx';
// The map styles of the library and of Unterwegs; they also size the placeholder.
import './offline.css';

const Panel = lazy(() => import('./MapPanel.tsx').then((module) => ({ default: module.MapPanel })));

/**
 * The saved-tour map; the map library loads with it, and a placeholder of the map's size holds its place.
 * A map that fails or loses its WebGL context is paused instead of blanking the screen.
 */
export function MapPanel(props: ComponentProps<typeof Panel>) {
  return (
    <MapGuard frame="offline-map">
      <Suspense fallback={<div className="offline-map" aria-busy="true" />}>
        <Panel {...props} />
      </Suspense>
    </MapGuard>
  );
}
