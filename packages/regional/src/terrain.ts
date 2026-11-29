import type { HazardCategory, HazardSeverity, Position } from '@wander/contracts';
import { bboxOf, distanceToLineM, inBbox, resampleLine } from './corridor.ts';
import type { Bbox, LineSample } from './corridor.ts';
import { inPolygons } from './line.ts';

/**
 * Terrain hazards along a line from OpenStreetMap way tags, mapped ground
 * cover and slope from an elevation model. Rules and thresholds follow the
 * prototype (analyse.ts): SAC scale from T3, slope from 30° (caution) and
 * 35° (hazard), glacier, scree. Everything here is pure; provider calls live
 * in apps/api.
 */

/** Spacing of the points at which terrain is judged. */
export const TERRAIN_SPACING_M = 25;
/** How close a mapped way must be to count as the way the route follows. */
export const WAY_MATCH_M = 20;
export const SLOPE_CAUTION_DEG = 30;
export const SLOPE_HAZARD_DEG = 35;

const SAC_LEVELS = [
  'hiking',
  'mountain_hiking',
  'demanding_mountain_hiking',
  'alpine_hiking',
  'demanding_alpine_hiking',
  'difficult_alpine_hiking',
];
/** SAC grade 1–6 for an OSM sac_scale value, 0 when absent or unknown. */
export const sacGrade = (value: string | undefined): number => (value === undefined ? 0 : SAC_LEVELS.indexOf(value) + 1);

const ROADS = new Set([
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'pedestrian',
]);

/** A mapped way with its tags, e.g. a path with sac_scale or a road. */
export interface MappedWay {
  ref: string;
  tags: Record<string, string>;
  line: Position[];
}

export type AreaKind = 'glacier' | 'scree' | 'bare_rock';

export interface MappedArea {
  ref: string;
  kind: AreaKind;
  name: string | null;
  /** GeoJSON MultiPolygon coordinates. */
  polygons: Position[][][];
}

/** What is known about one point of the route. Null fields were not checked. */
export interface PointFacts {
  sac: number;
  viaFerrata: { scale: string | null } | null;
  visibilityBad: boolean;
  road: boolean;
  area: { kind: AreaKind; name: string | null } | null;
  slopeDeg: number | null;
}

export interface TerrainFinding {
  /** Rule family; neighbouring points with the same key form one stretch. */
  key: 'sac' | 'via_ferrata' | 'slope' | 'glacier' | 'scree' | 'bare_rock';
  category: HazardCategory;
  severity: HazardSeverity;
  title: string;
  detail: string;
  source: 'osm' | 'dem';
  /** Metres along the drawn line. */
  fromM: number;
  toM: number;
}

interface Flag extends Omit<TerrainFinding, 'fromM' | 'toM'> {
  /** Worse within the same key; the stretch takes the title of its worst point. */
  rank: number;
}

const OSM_NOTE = 'Quelle: OpenStreetMap, Kartenstand ungeprüft.';

/** Rules for one point. Weather-dependent hazards belong to the forecast lane. */
export function flagsFor(facts: PointFacts, demResolutionM: number | null, winter = false): Flag[] {
  const flags: Flag[] = [];
  if (facts.sac >= 4) {
    flags.push({
      key: 'sac',
      category: 'exposure',
      severity: 'hazard',
      rank: facts.sac,
      source: 'osm',
      title: `Alpine Route (T${facts.sac})`,
      detail: `Der Weg ist als Alpinwanderung eingestuft (SAC T${facts.sac}): teils weglos oder ausgesetzt, stellenweise braucht man die Hände, Absturzgefahr. Nur mit alpiner Erfahrung. ${OSM_NOTE}`,
    });
  } else if (facts.sac === 3) {
    flags.push({
      key: 'sac',
      category: 'exposure',
      severity: 'caution',
      rank: 3,
      source: 'osm',
      title: 'Anspruchsvoller Bergweg (T3)',
      detail: `Der Weg ist als anspruchsvoller Bergweg eingestuft (SAC T3): ausgesetzte Stellen mit Absturzgefahr sind möglich. Trittsicherheit und gute Schuhe nötig. ${OSM_NOTE}`,
    });
  }
  if (facts.viaFerrata) {
    const scale = facts.viaFerrata.scale;
    flags.push({
      key: 'via_ferrata',
      category: 'via_ferrata',
      severity: 'hazard',
      rank: 1,
      source: 'osm',
      title: scale ? `Klettersteig (Schwierigkeit ${scale})` : 'Klettersteig',
      detail: `Die Route folgt einem gesicherten Klettersteig. Nur mit Klettersteigset, Helm und Erfahrung. ${OSM_NOTE}`,
    });
  }
  const slope = facts.slopeDeg;
  if (slope !== null && (!facts.road || winter) && slope >= SLOPE_CAUTION_DEG) {
    const steep = slope >= SLOPE_HAZARD_DEG;
    const grid = demResolutionM === null ? '' : ` (Rasterweite etwa ${Math.round(demResolutionM)} m)`;
    flags.push({
      key: 'slope',
      category: 'steep_trail',
      severity: steep ? 'hazard' : 'caution',
      rank: slope,
      source: 'dem',
      title: steep ? `Sehr steiles Gelände (bis ${Math.round(slope)}°)` : `Steiles Gelände (bis ${Math.round(slope)}°)`,
      detail: `Das Gelände ${winter ? 'bis etwa 40 m neben dem Weg' : 'am Weg'} ist laut Höhenmodell${grid} bis zu ${Math.round(slope)}° steil. Gemessen ist der Hang, nicht der Weg selbst. Bei Nässe, Schnee oder Eis steigt die Absturzgefahr deutlich.`,
    });
  }
  const area = facts.area;
  if (area?.kind === 'glacier') {
    flags.push({
      key: 'glacier',
      category: 'glacier',
      severity: 'hazard',
      rank: 1,
      source: 'osm',
      title: area.name ? `Gletscher (${area.name})` : 'Gletscher',
      detail: `Die Route führt laut Karte über einen Gletscher. Spalten können unter Schnee verborgen sein; wo sie liegen, weiß die App nicht. Nur angeseilt und mit Gletschererfahrung. ${OSM_NOTE}`,
    });
  } else if (area !== null && !facts.road) {
    const scree = area.kind === 'scree';
    flags.push({
      key: scree ? 'scree' : 'bare_rock',
      category: 'scree',
      severity: 'caution',
      rank: 1,
      source: 'osm',
      title: scree ? 'Geröll' : 'Felsgelände',
      detail: scree
        ? `Loses Gestein laut Karte: Man kommt langsamer voran, knickt leichter um, und in steilen Rinnen kann Steinschlag drohen. ${OSM_NOTE}`
        : `Die Route quert laut Karte offenen Fels: Trittsicherheit nötig, bei Nässe rutschig, Steinschlag möglich. ${OSM_NOTE}`,
    });
  }
  return flags;
}

/** Stretches shorter than this are dropped as noise; the elevation model and maps are not that exact. */
const MIN_LENGTH_M: Partial<Record<TerrainFinding['key'], number>> = { slope: 75, scree: 50, bare_rock: 50 };
/** Clean points between two flagged ones that still count as the same stretch. */
const BRIDGE_POINTS = 2;

/** Joins flagged neighbouring points into stretches; the worst point names the stretch. */
export function mergeFlags(samples: readonly LineSample[], flagsPerPoint: readonly Flag[][], extras: { visibilityBad: boolean[]; winter?: boolean }): TerrainFinding[] {
  type Open = Flag & { first: number; last: number };
  const open = new Map<string, Open>();
  const done: Open[] = [];
  flagsPerPoint.forEach((flags, i) => {
    for (const flag of flags) {
      const current = open.get(flag.key);
      if (current && i - current.last <= BRIDGE_POINTS + 1) {
        if (flag.severity === 'hazard' && current.severity === 'caution') Object.assign(current, { ...flag, first: current.first, last: i });
        else if (flag.severity === current.severity && flag.rank > current.rank) Object.assign(current, { ...flag, first: current.first, last: i });
        current.last = i;
      } else {
        if (current) done.push(current);
        open.set(flag.key, { ...flag, first: i, last: i });
      }
    }
  });
  done.push(...open.values());
  const lineEnd = samples[samples.length - 1]?.alongM ?? 0;
  const half = samples.length > 1 ? ((samples[1] as LineSample).alongM - (samples[0] as LineSample).alongM) / 2 : 0;
  return done
    .map(({ rank: _rank, first, last, ...flag }): TerrainFinding => {
      let detail = flag.detail;
      if (flag.key === 'sac' && extras.visibilityBad.slice(first, last + 1).some(Boolean)) {
        detail = `${detail} Der Pfad ist laut Karte stellenweise schlecht erkennbar.`;
      }
      return {
        ...flag,
        detail,
        fromM: Math.max(0, (samples[first] as LineSample).alongM - half),
        toM: Math.min(lineEnd, (samples[last] as LineSample).alongM + half),
      };
    })
    .filter((finding) => finding.toM - finding.fromM >= (extras.winter && finding.key === 'slope' ? TERRAIN_SPACING_M / 2 : MIN_LENGTH_M[finding.key] ?? 0) && finding.toM > finding.fromM)
    .sort((a, b) => a.fromM - b.fromM || a.toM - b.toM);
}

interface IndexedWay extends MappedWay {
  bbox: Bbox;
}

function nearestWay(position: Position, ways: readonly IndexedWay[]): IndexedWay | null {
  let best: IndexedWay | null = null;
  let bestM = WAY_MATCH_M;
  for (const way of ways) {
    if (!inBbox(position, way.bbox)) continue;
    const d = distanceToLineM(position, way.line);
    if (d <= bestM) [best, bestM] = [way, d];
  }
  return best;
}

export interface TerrainInput {
  /** Paths and roads near the line, or null when map data could not be obtained. */
  ways: MappedWay[] | null;
  /** Glacier, scree and bare-rock areas, or null when map data could not be obtained. */
  areas: MappedArea[] | null;
  /** Slope in degrees at each sample, null where the elevation model has no value; null when it was not reached. */
  slopes: (number | null)[] | null;
  demResolutionM: number | null;
  winter?: boolean;
}

/** The points at which a line is judged; slopes must be given for exactly these. */
export const terrainSamples = (coordinates: readonly Position[]): LineSample[] => resampleLine(coordinates, TERRAIN_SPACING_M);

/** Facts at every sample point of a line. */
export function pointFacts(samples: readonly LineSample[], input: TerrainInput): PointFacts[] {
  const ways = (input.ways ?? []).filter((way) => way.line.length > 0).map((way) => ({ ...way, bbox: bboxOf(way.line, WAY_MATCH_M) }));
  const areas = (input.areas ?? []).map((area) => ({ ...area, bbox: bboxOf(area.polygons.flat(2)) }));
  return samples.map((sample, i) => {
    const way = nearestWay(sample.position, ways);
    const tags = way?.tags ?? {};
    const area = areas.find((entry) => inBbox(sample.position, entry.bbox) && inPolygons(sample.position, entry.polygons)) ?? null;
    const ferrata = tags['highway'] === 'via_ferrata' || tags['via_ferrata_scale'] !== undefined;
    return {
      sac: sacGrade(tags['sac_scale']),
      viaFerrata: ferrata ? { scale: tags['via_ferrata_scale'] ?? null } : null,
      visibilityBad: ['bad', 'horrible', 'no'].includes(tags['trail_visibility'] ?? ''),
      road: ROADS.has(tags['highway'] ?? ''),
      area: area === null ? null : { kind: area.kind, name: area.name },
      slopeDeg: input.slopes?.[i] ?? null,
    };
  });
}

/** Terrain hazards along one line, in metres along that line. */
export function assessTerrain(samples: readonly LineSample[], input: TerrainInput): TerrainFinding[] {
  const facts = pointFacts(samples, input);
  return mergeFlags(
    samples,
    facts.map((entry) => flagsFor(entry, input.demResolutionM, input.winter)),
    { visibilityBad: facts.map((entry) => entry.visibilityBad), winter: input.winter === true },
  );
}

/**
 * Stretches of a line where the elevation model gave a slope, in metres along
 * the line. Used to state honest partial coverage.
 */
export function coveredRuns(samples: readonly LineSample[], slopes: readonly (number | null)[]): { fromM: number; toM: number }[] {
  const runs: { fromM: number; toM: number }[] = [];
  const half = samples.length > 1 ? ((samples[1] as LineSample).alongM - (samples[0] as LineSample).alongM) / 2 : 0;
  const end = samples[samples.length - 1]?.alongM ?? 0;
  samples.forEach((sample, i) => {
    if (slopes[i] === null || slopes[i] === undefined) return;
    const fromM = Math.max(0, sample.alongM - half);
    const toM = Math.min(end, sample.alongM + half);
    const last = runs[runs.length - 1];
    if (last && fromM <= last.toM + 1e-6) last.toM = toM;
    else runs.push({ fromM, toM });
  });
  return runs.filter((run) => run.toM > run.fromM);
}

// --- Elevation model ---------------------------------------------------------

/** Height in metres from one pixel of a Terrarium-encoded tile. */
export const terrariumHeight = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

/** Global pixel coordinates of a position in a web-mercator pyramid of `size`-pixel tiles. */
export function pixelOf(position: Position, zoom: number, size: number): { x: number; y: number } {
  const n = size * 2 ** zoom;
  const lat = (position[1] * Math.PI) / 180;
  return {
    x: ((position[0] + 180) / 360) * n - 0.5,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n - 0.5,
  };
}

/** Ground size of one pixel in metres at a latitude. */
export const pixelSizeM = (lat: number, zoom: number, size: number): number =>
  (40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (size * 2 ** zoom);

/** Height lookup for global pixel coordinates; null where no tile was obtained. */
export type PixelHeight = (x: number, y: number) => number | null;

/** Height at a position, bilinear between the four nearest pixels. */
export function heightAt(position: Position, zoom: number, size: number, pixel: PixelHeight): number | null {
  const { x, y } = pixelOf(position, zoom, size);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const a = pixel(x0, y0);
  const b = pixel(x0 + 1, y0);
  const c = pixel(x0, y0 + 1);
  const d = pixel(x0 + 1, y0 + 1);
  if (a === null || b === null || c === null || d === null) return null;
  const tx = x - x0;
  const ty = y - y0;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** Positions north, south, east and west of a point at `spanM`, for a central-difference slope. */
export function slopeProbes(position: Position, spanM: number): [Position, Position, Position, Position] {
  const dLat = spanM / 111_320;
  const dLon = dLat / Math.cos((position[1] * Math.PI) / 180);
  const [lon, lat] = position;
  return [
    [lon, lat + dLat],
    [lon, lat - dLat],
    [lon + dLon, lat],
    [lon - dLon, lat],
  ];
}

/** Steepness of the ground in degrees from heights north, south, east and west at `spanM`. */
export function slopeDeg(north: number, south: number, east: number, west: number, spanM: number): number {
  const gx = (east - west) / (2 * spanM);
  const gy = (north - south) / (2 * spanM);
  return (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
}

/**
 * Slope at a position. The span is about 20 m, the scale that matters for a
 * slipping hiker; coarse data forces a wider span.
 */
export function slopeAt(position: Position, zoom: number, size: number, pixel: PixelHeight): number | null {
  const spanM = Math.max(10, pixelSizeM(position[1], zoom, size) * 1.5);
  const heights = slopeProbes(position, spanM).map((probe) => heightAt(probe, zoom, size, pixel));
  if (heights.some((h) => h === null)) return null;
  const [n, s, e, w] = heights as [number, number, number, number];
  return slopeDeg(n, s, e, w, spanM);
}

/** Tile keys "x/y" needed to judge slope at these positions, including the probe margin. */
export function tilesFor(positions: readonly Position[], zoom: number, size: number): { x: number; y: number }[] {
  const keys = new Map<string, { x: number; y: number }>();
  const max = 2 ** zoom - 1;
  for (const position of positions) {
    const spanM = Math.max(10, pixelSizeM(position[1], zoom, size) * 1.5);
    for (const probe of [position, ...slopeProbes(position, spanM)]) {
      const { x, y } = pixelOf(probe, zoom, size);
      for (const px of [Math.floor(x), Math.floor(x) + 1]) {
        for (const py of [Math.floor(y), Math.floor(y) + 1]) {
          const tx = Math.min(max, Math.max(0, Math.floor(px / size)));
          const ty = Math.min(max, Math.max(0, Math.floor(py / size)));
          keys.set(`${tx}/${ty}`, { x: tx, y: ty });
        }
      }
    }
  }
  return [...keys.values()];
}
