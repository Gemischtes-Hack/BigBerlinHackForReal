/** Shown instead of tilting a flat map when no elevation tiles can be loaded. */
export const OFFLINE_3D_HINT = '3D needs a connection: terrain for this area is not stored on this device.';
/** Shown while the first elevation tiles are still on their way. */
export const LOADING_3D_HINT = 'Loading terrain …';

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Initial bearing from a to b in degrees, 0 = north, clockwise. */
export function bearingBetween([lng1, lat1]: readonly [number, number], [lng2, lat2]: readonly [number, number]): number {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lng2 - lng1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * The bearing the 3D camera looks along: from the start of the route towards
 * its end, or towards its farthest point on a loop, so the stage runs away
 * from the viewer and the terrain around it rises into view. Returned in
 * MapLibre's range (−180, 180]; 0 for routes too short to have a direction.
 */
export function routeBearing(coordinates: readonly (readonly [number, number])[]): number {
  if (coordinates.length < 2) return 0;
  const start = coordinates[0]!;
  let target = coordinates.at(-1)!;
  const span = (p: readonly [number, number]) => Math.hypot((p[0] - start[0]) * Math.cos(toRad(start[1])), p[1] - start[1]);
  // A loop ends where it began; look at the part of it farthest away instead.
  if (span(target) < 0.002) {
    for (const point of coordinates) if (span(point) > span(target)) target = point;
  }
  if (span(target) < 1e-6) return 0;
  const bearing = Math.round(bearingBetween(start, target));
  return bearing > 180 ? bearing - 360 : bearing;
}
