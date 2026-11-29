/** Deterministic measurement of routed geometry. Coordinates are [lon, lat, elevation m]. */
export type Coord = [number, number, number];

export interface PlaceRef {
  name: string;
  lon: number;
  lat: number;
}

export interface Visit {
  name: string;
  /** Closest distance from the place to the measured path, metres. */
  distanceM: number;
  matched: boolean;
}

export interface Measures {
  distanceKm: number;
  ascentM: number;
  descentM: number;
  /** Walking time from DIN 33466 style rule: 4 km/h, 300 hm/h up, 500 hm/h down. */
  durationMin: number;
}

export interface Alternative {
  id: string;
  label: string;
  coordinates: Coord[];
  measures: Measures;
  visits: Visit[];
  matches: string[];
  misses: string[];
}

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Point at a distance (m) and bearing (deg) from origin. */
export function offset(origin: [number, number], distanceM: number, bearingDeg: number): [number, number] {
  const d = distanceM / R;
  const b = rad(bearingDeg);
  const lat1 = rad(origin[1]);
  const lon1 = rad(origin[0]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI];
}

/** Elevation gain with a 3 m hysteresis so DEM noise does not inflate ascent. */
export function measure(coords: readonly Coord[]): Measures {
  let dist = 0;
  let up = 0;
  let down = 0;
  let ref = coords[0]?.[2] ?? 0;
  for (let i = 1; i < coords.length; i++) {
    const p = coords[i - 1] as Coord;
    const q = coords[i] as Coord;
    dist += haversineM([p[0], p[1]], [q[0], q[1]]);
    const delta = q[2] - ref;
    if (delta >= 3) {
      up += delta;
      ref = q[2];
    } else if (delta <= -3) {
      down -= delta;
      ref = q[2];
    }
  }
  const km = dist / 1000;
  const horizontal = km / 4;
  const vertical = up / 300 + down / 500;
  const hours = Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2;
  return { distanceKm: round(km, 2), ascentM: Math.round(up), descentM: Math.round(down), durationMin: Math.round(hours * 60) };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Distance from point P to segment AB in metres (local equirectangular projection). */
function pointSegmentM(p: [number, number], a: [number, number], b: [number, number]): number {
  const k = Math.cos(rad(p[1]));
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1];
  const bx = (b[0] - p[0]) * k, by = b[1] - p[1];
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
  const x = ax + t * dx, y = ay + t * dy;
  return rad(Math.sqrt(x * x + y * y)) * R;
}

export const VISIT_TOLERANCE_M = 150;

/** A claimed visit counts only when the place lies within tolerance of the measured path. */
export function visits(coords: readonly Coord[], places: readonly PlaceRef[], toleranceM = VISIT_TOLERANCE_M): Visit[] {
  return places.map((place) => {
    let best = Infinity;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1] as Coord;
      const b = coords[i] as Coord;
      best = Math.min(best, pointSegmentM([place.lon, place.lat], [a[0], a[1]], [b[0], b[1]]));
    }
    if (coords.length === 1) best = haversineM([place.lon, place.lat], [coords[0]![0], coords[0]![1]]);
    return { name: place.name, distanceM: Math.round(best), matched: best <= toleranceM };
  });
}

export interface Targets {
  lengthKm: number;
  ascentM: number;
  loop: boolean;
}

/** Explains matches and misses of one candidate against the intent. */
export function explain(measures: Measures, v: readonly Visit[], targets: Targets, coords: readonly Coord[]) {
  const matches: string[] = [];
  const misses: string[] = [];
  const lengthDev = (measures.distanceKm - targets.lengthKm) / targets.lengthKm;
  if (Math.abs(lengthDev) <= 0.2) matches.push(`Length ${measures.distanceKm} km, close to ${targets.lengthKm} km`);
  else misses.push(`Length ${measures.distanceKm} km instead of ${targets.lengthKm} km (${lengthDev > 0 ? '+' : ''}${Math.round(lengthDev * 100)} %)`);
  if (measures.ascentM <= targets.ascentM * 1.2) matches.push(`Aufstieg ${measures.ascentM} hm im Rahmen (Ziel ${targets.ascentM} hm)`);
  else misses.push(`Ascent ${measures.ascentM} m, above ${targets.ascentM} m`);
  for (const visit of v) {
    if (visit.matched) matches.push(`${visit.name} is on the route (${visit.distanceM} m)`);
    else misses.push(`${visit.name} not reached (${visit.distanceM} m away)`);
  }
  if (targets.loop && coords.length > 1) {
    const first = coords[0] as Coord;
    const last = coords[coords.length - 1] as Coord;
    const gap = haversineM([first[0], first[1]], [last[0], last[1]]);
    if (gap <= 300) matches.push('Loop');
    else misses.push(`Not a loop: ends ${Math.round(gap)} m from the start`);
  }
  return { matches, misses };
}

/** Share of sampled points of `a` that lie within 50 m of `b`. */
export function overlap(a: readonly Coord[], b: readonly Coord[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const step = Math.max(1, Math.floor(a.length / 40));
  let near = 0;
  let total = 0;
  for (let i = 0; i < a.length; i += step) {
    const p = a[i] as Coord;
    total++;
    if (visits(b, [{ name: '', lon: p[0], lat: p[1] }], 50)[0]!.matched) near++;
  }
  return near / total;
}

/** Keeps at most `max` candidates that differ by more than 15 % of their path. */
export function distinct<T extends { coordinates: Coord[] }>(candidates: readonly T[], max = 3): T[] {
  const kept: T[] = [];
  for (const c of candidates) {
    if (c.coordinates.length < 2) continue;
    if (kept.every((k) => overlap(c.coordinates, k.coordinates) < 0.85)) kept.push(c);
    if (kept.length === max) break;
  }
  return kept;
}

/** Measures one routed track and explains it against the intent. */
export function buildAlternative(id: string, label: string, coordinates: Coord[], places: readonly PlaceRef[], targets: Targets): Alternative {
  const m = measure(coordinates);
  const v = visits(coordinates, places);
  return { id, label, coordinates, measures: m, visits: v, ...explain(m, v, targets, coordinates) };
}

/** Closest to the requested length first. */
export function rankByLength<T extends { measures: Measures }>(alts: readonly T[], lengthKm: number): T[] {
  return [...alts].sort((a, b) => Math.abs(a.measures.distanceKm - lengthKm) - Math.abs(b.measures.distanceKm - lengthKm));
}
