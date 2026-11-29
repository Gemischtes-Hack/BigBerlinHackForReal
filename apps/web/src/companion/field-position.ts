import type { Position } from '@wander/contracts';
import type { MeasuredPosition } from '@wander/offline/companion';
import type { LocationReading } from './position.ts';

/** Farther than this from the route, the device is not on the tour: the companion uses the demo position. */
export const DEMO_RADIUS_M = 5_000;

const EARTH_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** Shortest distance from a point to a set of lines, in metres (local flat projection, fine at this scale). */
export function distanceToRouteM(point: Position, lines: readonly (readonly Position[])[]): number {
  const [lon0, lat0] = point;
  const kx = Math.cos(lat0 * RAD) * RAD * EARTH_M;
  const ky = RAD * EARTH_M;
  const xy = ([lon, lat]: Position): [number, number] => [(lon - lon0) * kx, (lat - lat0) * ky];
  let best = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    for (let index = 0; index < line.length; index++) {
      const [ax, ay] = xy(line[index]!);
      const next = line[index + 1];
      if (!next) {
        best = Math.min(best, Math.hypot(ax, ay));
        continue;
      }
      const [bx, by] = xy(next);
      const dx = bx - ax;
      const dy = by - ay;
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

export type DemoReason = { reason: 'far'; awayM: number } | { reason: 'nofix' };

export interface FieldPosition {
  /** The fix the tour answers and the map use; null means the demo position along the stage. */
  location: MeasuredPosition | null;
  /** Why the demo position is used; null when the answers follow the device. */
  demo: DemoReason | null;
  /** How far the real fix is from the route, when there is one and a route. */
  awayM: number | null;
}

/**
 * Off the route (or without a fix) the companion counts from the demo position along the stage
 * instead of from a fix hundreds of kilometres away. `useRealGps` lets the hiker insist on the device.
 * The real fix stays available for the emergency view either way.
 */
export function fieldPosition(
  reading: LocationReading,
  lines: readonly (readonly Position[])[] | null,
  useRealGps: boolean,
): FieldPosition {
  const fix = reading.location;
  // while the first fix is still coming, nothing is claimed yet
  if (fix === null) return { location: null, demo: lines && reading.status !== 'pending' ? { reason: 'nofix' } : null, awayM: null };
  if (!lines || lines.length === 0) return { location: fix, demo: null, awayM: null };
  const awayM = distanceToRouteM(fix.position, lines);
  if (awayM <= DEMO_RADIUS_M || useRealGps) return { location: fix, demo: null, awayM };
  return { location: null, demo: { reason: 'far', awayM }, awayM };
}
