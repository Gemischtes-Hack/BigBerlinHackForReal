import type { Position } from '@wander/contracts';
import { haversineM } from '@wander/contracts';

const M_PER_DEG = 111_320;

/** Running length in metres at every vertex, starting at 0. */
export function runningLengthsM(coordinates: readonly Position[]): number[] {
  let total = 0;
  return coordinates.map((position, i) => (total += i === 0 ? 0 : haversineM(coordinates[i - 1] as Position, position)));
}

export interface LineSample {
  /** Metres along the drawn line. */
  alongM: number;
  position: Position;
}

/** Points every `spacingM` along a line, plus the exact end. */
export function resampleLine(coordinates: readonly Position[], spacingM: number): LineSample[] {
  const cum = runningLengthsM(coordinates);
  const total = cum[cum.length - 1] ?? 0;
  const first = coordinates[0];
  if (first === undefined) return [];
  if (total <= 0) return [{ alongM: 0, position: first }];
  const count = Math.max(1, Math.round(total / spacingM));
  const out: LineSample[] = [];
  let segment = 0;
  for (let k = 0; k <= count; k += 1) {
    const target = (total * k) / count;
    while (segment < cum.length - 2 && (cum[segment + 1] as number) < target) segment += 1;
    const a = coordinates[segment] as Position;
    const b = (coordinates[segment + 1] ?? a) as Position;
    const start = cum[segment] as number;
    const span = ((cum[segment + 1] ?? start) as number) - start;
    const t = span > 0 ? Math.min(1, Math.max(0, (target - start) / span)) : 0;
    out.push({ alongM: target, position: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] });
  }
  return out;
}

/** Planar metres of `point` relative to `origin`; accurate over the few hundred metres a corridor spans. */
function local(origin: Position, point: Position): [number, number] {
  const k = Math.cos((origin[1] * Math.PI) / 180) * M_PER_DEG;
  return [(point[0] - origin[0]) * k, (point[1] - origin[1]) * M_PER_DEG];
}

/** Shortest distance in metres from a point to a polyline. */
export function distanceToLineM(point: Position, line: readonly Position[]): number {
  if (line.length === 1) return haversineM(point, line[0] as Position);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i += 1) {
    const [ax, ay] = local(point, line[i - 1] as Position);
    const [bx, by] = local(point, line[i] as Position);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq)) : 0;
    best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
  }
  return best;
}

export interface Projection {
  /** Metres along the drawn line to the nearest point. */
  alongM: number;
  /** Straight-line metres from the line to the point. */
  offM: number;
}

/** Nearest point of a line to a place, measured on the segments, not only at vertices. */
export function projectOntoLine(point: Position, coordinates: readonly Position[], cum: readonly number[]): Projection {
  if (coordinates.length === 1) return { alongM: 0, offM: haversineM(point, coordinates[0] as Position) };
  let best: Projection = { alongM: 0, offM: Number.POSITIVE_INFINITY };
  for (let i = 1; i < coordinates.length; i += 1) {
    const [ax, ay] = local(point, coordinates[i - 1] as Position);
    const [bx, by] = local(point, coordinates[i] as Position);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSq)) : 0;
    const offM = Math.hypot(ax + dx * t, ay + dy * t);
    if (offM < best.offM) {
      const start = cum[i - 1] as number;
      best = { alongM: start + ((cum[i] as number) - start) * t, offM };
    }
  }
  return best;
}

export type Bbox = [west: number, south: number, east: number, north: number];

export function bboxOf(positions: readonly Position[], padM = 0): Bbox {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lon, lat] of positions) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  const padLat = padM / M_PER_DEG;
  const padLon = padLat / Math.cos((((s + n) / 2) * Math.PI) / 180);
  return [w - padLon, s - padLat, e + padLon, n + padLat];
}

export const inBbox = (position: Position, [w, s, e, n]: Bbox): boolean =>
  position[0] >= w && position[0] <= e && position[1] >= s && position[1] <= n;

/**
 * A line thinned to points at least `spacingM` apart, ends kept. Used to send
 * a corridor to a map server without thousands of vertices.
 */
export function thinLine(coordinates: readonly Position[], spacingM: number): Position[] {
  const out: Position[] = [];
  for (const position of coordinates) {
    const last = out[out.length - 1];
    if (last === undefined || haversineM(last, position) >= spacingM) out.push(position);
  }
  const end = coordinates[coordinates.length - 1];
  if (end !== undefined && out[out.length - 1] !== end) out.push(end);
  return out;
}

/** Turns a distance along the drawn line into the contract's stage distance (the stage's stated length). */
export const toStageM = (alongM: number, lineLengthM: number, stageDistanceM: number): number =>
  lineLengthM > 0 ? Math.min(stageDistanceM, Math.max(0, (alongM / lineLengthM) * stageDistanceM)) : 0;
