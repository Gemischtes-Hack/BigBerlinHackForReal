import type { Position } from './primitives.ts';

const EARTH_RADIUS_M = 6_371_008.8;
const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in metres between two [lon, lat] positions. */
export function haversineM(a: Position, b: Position): number {
  const dLat = toRadians(b[1] - a[1]);
  const dLon = toRadians(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a[1])) * Math.cos(toRadians(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Running length in metres at each vertex, starting at 0. */
export function cumulativeLengthsM(coordinates: readonly Position[]): number[] {
  const lengths: number[] = [];
  let total = 0;
  let previous: Position | undefined;
  for (const position of coordinates) {
    if (previous !== undefined) total += haversineM(previous, position);
    lengths.push(total);
    previous = position;
  }
  return lengths;
}

export function roundCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Position at `lengthM` along a line, measured with the line's own cumulative lengths. */
export function pointAtLength(
  coordinates: readonly Position[],
  cumulative: readonly number[],
  lengthM: number,
): Position {
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  if (first === undefined || last === undefined) throw new Error('A line needs at least one position');
  if (lengthM <= 0) return [first[0], first[1]];

  for (let i = 1; i < coordinates.length; i += 1) {
    const end = cumulative[i];
    const start = cumulative[i - 1];
    const a = coordinates[i - 1];
    const b = coordinates[i];
    if (end === undefined || start === undefined || a === undefined || b === undefined) break;
    if (lengthM <= end) {
      const t = end === start ? 0 : (lengthM - start) / (end - start);
      return [roundCoordinate(a[0] + (b[0] - a[0]) * t), roundCoordinate(a[1] + (b[1] - a[1]) * t)];
    }
  }
  return [last[0], last[1]];
}
