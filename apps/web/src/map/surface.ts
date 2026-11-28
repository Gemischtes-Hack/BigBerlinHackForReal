import { createContext, useContext } from 'react';
import type { Point } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';

/** Space covered by panels on each edge of the map, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * What an overlay needs from whichever renderer draws the map. The WebGL map
 * and the plain SVG map both implement it, so markers, the place callout and
 * route taps behave the same in either.
 */
export interface Surface {
  /** Position inside the map container. */
  project(lngLat: LngLat): Point;
  /** Called whenever projected positions may have changed. */
  subscribe(listener: () => void): () => void;
}

export const SurfaceContext = createContext<Surface | null>(null);

export function useSurface(): Surface {
  const surface = useContext(SurfaceContext);
  if (!surface) throw new Error('Map overlays need a Surface');
  return surface;
}

export function createEmitter() {
  const listeners = new Set<() => void>();
  return {
    emit: () => listeners.forEach((listener) => listener()),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
