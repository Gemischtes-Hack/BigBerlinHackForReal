import type { Hazard, HazardSeverity, LngLat, ProfileSample, Weather } from './model.ts';

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A line with the distance along the stage at every vertex. The contract
 * states the stage length; vertex distances are scaled to it so profile
 * samples, hazards and geometry share one axis.
 */
export interface MeasuredLine {
  coordinates: readonly LngLat[];
  /** Distance along the stage at each vertex, metres, non-decreasing. */
  at: readonly number[];
  totalM: number;
}

export function measureLine(coordinates: readonly LngLat[], statedLengthM?: number): MeasuredLine {
  const raw: number[] = [0];
  for (let i = 1; i < coordinates.length; i++) {
    raw.push(raw[i - 1]! + haversineM(coordinates[i - 1]!, coordinates[i]!));
  }
  const measured = raw[raw.length - 1] ?? 0;
  const totalM = statedLengthM ?? measured;
  const scale = measured > 0 ? totalM / measured : 0;
  return { coordinates, at: raw.map((d) => d * scale), totalM };
}

/** Index i such that values[i] <= x <= values[i + 1]. */
function segmentIndex(values: readonly number[], x: number): number {
  let lo = 0;
  let hi = values.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (values[mid]! <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function positionAt(line: MeasuredLine, distanceM: number): LngLat {
  const { coordinates, at } = line;
  if (coordinates.length === 0) throw new Error('Cannot locate a position on an empty line');
  if (coordinates.length === 1) return coordinates[0]!;
  const d = clamp(distanceM, 0, line.totalM);
  const i = segmentIndex(at, d);
  const a = coordinates[i]!;
  const b = coordinates[i + 1]!;
  const span = at[i + 1]! - at[i]!;
  const t = span > 0 ? (d - at[i]!) / span : 0;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The part of the line between two distances, including interpolated ends. */
export function sliceLine(line: MeasuredLine, fromM: number, toM: number): LngLat[] {
  const from = clamp(Math.min(fromM, toM), 0, line.totalM);
  const to = clamp(Math.max(fromM, toM), 0, line.totalM);
  const out: LngLat[] = [positionAt(line, from)];
  for (let i = 0; i < line.at.length; i++) {
    const d = line.at[i]!;
    if (d > from && d < to) out.push(line.coordinates[i]!);
  }
  out.push(positionAt(line, to));
  return out;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Closest point of a projected line to a screen point. Works in pixels so the
 * tap tolerance means the same thing at every zoom and in every renderer.
 */
export function nearestOnLine(
  projected: readonly Point[],
  at: readonly number[],
  target: Point,
): { distanceM: number; offsetPx: number } | null {
  if (projected.length === 0) return null;
  let best = { distanceM: at[0] ?? 0, offsetPx: Math.hypot(projected[0]!.x - target.x, projected[0]!.y - target.y) };
  for (let i = 0; i < projected.length - 1; i++) {
    const a = projected[i]!;
    const b = projected[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? clamp(((target.x - a.x) * dx + (target.y - a.y) * dy) / lengthSq, 0, 1) : 0;
    const offsetPx = Math.hypot(a.x + dx * t - target.x, a.y + dy * t - target.y);
    if (offsetPx < best.offsetPx) {
      best = { distanceM: at[i]! + (at[i + 1]! - at[i]!) * t, offsetPx };
    }
  }
  return best;
}

export interface Moment {
  distanceM: number;
  elevationM: number;
  /** Predicted arrival, UTC ISO string. */
  time: string;
  weather: Weather | null;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Conditions at any distance, interpolated between the two enclosing samples. */
export function momentAt(profile: readonly ProfileSample[], distanceM: number): Moment {
  if (profile.length === 0) throw new Error('Cannot sample an empty profile');
  const first = profile[0]!;
  const last = profile[profile.length - 1]!;
  const d = clamp(distanceM, first.distanceM, last.distanceM);
  if (profile.length === 1) return { ...first, distanceM: d };

  const i = segmentIndex(
    profile.map((s) => s.distanceM),
    d,
  );
  const a = profile[i]!;
  const b = profile[i + 1]!;
  const span = b.distanceM - a.distanceM;
  const t = span > 0 ? (d - a.distanceM) / span : 0;
  const time = new Date(lerp(Date.parse(a.time), Date.parse(b.time), t)).toISOString();

  // A value interpolated from one known and one unknown sample would look
  // measured, so a gap on either side keeps the whole moment unknown.
  const weather: Weather | null =
    a.weather && b.weather
      ? {
          temperatureC: lerp(a.weather.temperatureC, b.weather.temperatureC, t),
          apparentTemperatureC: lerp(a.weather.apparentTemperatureC, b.weather.apparentTemperatureC, t),
          windKmh: lerp(a.weather.windKmh, b.weather.windKmh, t),
          gustKmh: lerp(a.weather.gustKmh, b.weather.gustKmh, t),
          precipitationMmH: lerp(a.weather.precipitationMmH, b.weather.precipitationMmH, t),
          freezingLevelM: lerp(a.weather.freezingLevelM, b.weather.freezingLevelM, t),
        }
      : null;

  return { distanceM: d, elevationM: lerp(a.elevationM, b.elevationM, t), time, weather };
}

/** Where the hiker is at an instant, for playback along the route clock. */
export function distanceAtTime(profile: readonly ProfileSample[], timeMs: number): number {
  if (profile.length === 0) return 0;
  const times = profile.map((s) => Date.parse(s.time));
  const t = clamp(timeMs, times[0]!, times[times.length - 1]!);
  const i = segmentIndex(times, t);
  const a = profile[i]!;
  const b = profile[Math.min(i + 1, profile.length - 1)]!;
  const span = times[Math.min(i + 1, times.length - 1)]! - times[i]!;
  return span > 0 ? lerp(a.distanceM, b.distanceM, (t - times[i]!) / span) : a.distanceM;
}

export function hazardsAt(hazards: readonly Hazard[], distanceM: number): Hazard[] {
  return hazards.filter((h) => distanceM >= h.fromM && distanceM <= h.toM);
}

const rank: Record<HazardSeverity, number> = { caution: 1, hazard: 2 };

export function mostSevere(hazards: readonly Hazard[]): Hazard | null {
  let best: Hazard | null = null;
  for (const h of hazards) if (!best || rank[h.severity] > rank[best.severity]) best = h;
  return best;
}

export interface SeverityInterval {
  fromM: number;
  toM: number;
  severity: HazardSeverity;
}

/** Non-overlapping intervals carrying the highest severity that applies. */
export function severityIntervals(hazards: readonly Hazard[]): SeverityInterval[] {
  const cuts = [...new Set(hazards.flatMap((h) => [h.fromM, h.toM]))].sort((a, b) => a - b);
  const out: SeverityInterval[] = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const fromM = cuts[i]!;
    const toM = cuts[i + 1]!;
    const top = mostSevere(hazards.filter((h) => h.fromM < toM && h.toM > fromM));
    if (!top) continue;
    const previous = out[out.length - 1];
    if (previous && previous.severity === top.severity && previous.toM === fromM) previous.toM = toM;
    else out.push({ fromM, toM, severity: top.severity });
  }
  return out;
}

/**
 * Rows for the interval band under the profile, so overlapping hazards each
 * keep their own visible extent.
 */
export function assignLanes(hazards: readonly Hazard[]): Map<string, number> {
  const laneEnds: number[] = [];
  const lanes = new Map<string, number>();
  for (const h of [...hazards].sort((a, b) => a.fromM - b.fromM || a.toM - b.toM)) {
    let lane = laneEnds.findIndex((end) => end <= h.fromM);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = h.toM;
    lanes.set(h.id, lane);
  }
  return lanes;
}

/**
 * Anchor distances for map markers. Each starts at the middle of its interval.
 * Any two that are closer than `minSeparation` are stepped apart along the
 * route, each staying inside its own interval.
 *
 * `separation` measures how far apart two route distances appear, in the same
 * unit as `minSeparation`: screen pixels on the map, where a winding route can
 * bring distant stretches close together. Intervals too short to separate
 * keep overlapping markers; the ordered list remains the way to reach each.
 */
export function placeMarkers(
  hazards: readonly Hazard[],
  separation: (aDistanceM: number, bDistanceM: number) => number,
  minSeparation: number,
  stepM: number,
): Map<string, number> {
  const items = hazards
    .map((h) => ({ h, d: (h.fromM + h.toM) / 2 }))
    .sort((a, b) => a.d - b.d || a.h.fromM - b.h.fromM);

  if (minSeparation > 0 && stepM > 0) {
    for (let pass = 0; pass < 200; pass++) {
      let moved = false;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i]!;
          const b = items[j]!;
          if (separation(a.d, b.d) >= minSeparation) continue;
          const nextA = clamp(a.d - stepM, a.h.fromM, a.h.toM);
          const nextB = clamp(b.d + stepM, b.h.fromM, b.h.toM);
          moved ||= nextA !== a.d || nextB !== b.d;
          a.d = nextA;
          b.d = nextB;
        }
      }
      if (!moved) break;
    }
  }
  return new Map(items.map(({ h, d }) => [h.id, d]));
}

export function bounds(coordinates: readonly LngLat[]): [west: number, south: number, east: number, north: number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lng, lat] of coordinates) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}
