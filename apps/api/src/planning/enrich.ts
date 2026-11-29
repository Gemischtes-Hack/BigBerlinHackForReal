import { createHash } from 'node:crypto';
import { parseTour } from '@wander/contracts';
import type { Position, Tour } from '@wander/contracts';
import {
  LINE_STAGE_ID,
  PLACES_EVIDENCE,
  annotateWith,
  bboxOf,
  enrichWith,
  pixelSizeM,
  runningLengthsM,
  slopeAt,
  slopeProbes,
  terrainSamples,
  terrariumHeight,
  tilesFor,
} from '@wander/regional';
import type { EnrichmentData, LineAnnotation, MapData, MappedArea, MappedPlace, MappedWay, SlopeData } from '@wander/regional';
import { stitch, wayGeometry } from '../regional/overpass.ts';
import { fetchViewPeaks } from './peaks.ts';
import { decodePng } from './png.ts';
import type { Fetch } from './providers.ts';

/**
 * Terrain hazards and places along a route: one Overpass query per route for
 * way tags, ground cover and places, and slope from Terrarium elevation tiles.
 * The rules live in @wander/regional; this module only fetches and decodes.
 * It never fails a tour: an unreachable source becomes "nicht geprüft".
 */

export interface EnrichDeps {
  fetch: Fetch;
  now: () => number;
  /** Budget for the whole enrichment; each source gets this much at most. */
  timeoutMs: number;
}

const UA = { 'User-Agent': 'wander-hackathon-planner/0.1 (terrain check)' };

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
/** Serves Switzerland only, but fast; asked first for Swiss routes. */
const SWISS_ENDPOINT = 'https://overpass.osm.ch/api/interpreter';
const HEDGE_MS = 4000;
const FAILURE_RETRY_MS = 60_000;
const mapFailures = new Map<string, { until: number; result: MapData }>();

function overpassEndpoints([w, s, e, n]: [number, number, number, number]): string[] {
  const swiss = w > 5.9 && e < 10.5 && s > 45.8 && n < 47.85;
  return swiss ? [SWISS_ENDPOINT, ...OVERPASS_ENDPOINTS] : OVERPASS_ENDPOINTS;
}
export const DEM_TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const DEM_ZOOM = 13;
const DEM_SIZE = 256;
/** The corridor is sent as boxes around pieces of the route about this long; bbox filters are fast on Overpass. */
const CHUNK_M = 2500;
const MAX_CHUNKS = 40;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

// --- Overpass -----------------------------------------------------------------

/** Pieces of the route, each as an Overpass bbox "s,w,n,e" padded by `padM`. */
function chunkBoxes(lines: readonly Position[][], padM: number): string[] {
  const lengthM = lines.reduce((sum, line) => sum + (runningLengthsM(line).at(-1) ?? 0), 0);
  const chunkM = Math.max(CHUNK_M, lengthM / MAX_CHUNKS);
  const boxes: string[] = [];
  for (const line of lines) {
    const cum = runningLengthsM(line);
    let piece: Position[] = [];
    let pieceStart = 0;
    line.forEach((position, i) => {
      piece.push(position);
      const at = cum[i] ?? 0;
      if (at - pieceStart >= chunkM || i === line.length - 1) {
        const [w, s, e, n] = bboxOf(piece, padM);
        boxes.push([s, w, n, e].map((v) => v.toFixed(5)).join(','));
        piece = [position];
        pieceStart = at;
      }
    });
  }
  return boxes;
}

/**
 * One query: ways the route follows, ground cover under it, places beside it.
 * Boxes overselect; exact distances to the line are applied in @wander/regional.
 */
export function corridorQuery(lines: readonly Position[][]): string {
  const near = chunkBoxes(lines, 40);
  const beside = chunkBoxes(lines, 500);
  const each = (boxes: string[], filter: string) => boxes.map((box) => `${filter}(${box});`).join('');
  return [
    '[out:json][timeout:25];',
    '(',
    each(near, 'way["highway"]["sac_scale"]'),
    each(near, 'way["highway"="via_ferrata"]'),
    each(near, 'way["highway"]["via_ferrata_scale"]'),
    each(near, 'way["highway"]["trail_visibility"]'),
    each(near, 'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)$"]'),
    ');out tags geom qt;',
    // Areas by box: a route inside a large glacier is far from its outline.
    '(',
    each(near, 'way["natural"~"^(glacier|scree|bare_rock)$"]'),
    each(near, 'relation["natural"~"^(glacier|scree|bare_rock)$"]'),
    ');out tags geom qt;',
    '(',
    each(beside, 'nwr["tourism"~"^(alpine_hut|wilderness_hut|viewpoint|camp_site)$"]'),
    each(beside, 'nwr["amenity"~"^(shelter|drinking_water|water_point|toilets|restaurant|cafe|biergarten|parking|emergency_phone)$"]'),
    each(beside, 'node["man_made"="water_tap"]'),
    each(beside, 'node["natural"~"^(spring|peak|saddle)$"]'),
    each(beside, 'node["mountain_pass"="yes"]'),
    each(beside, 'node["emergency"="phone"]'),
    each(beside, 'nwr["railway"~"^(station|halt)$"]'),
    each(beside, 'nwr["aerialway"="station"]'),
    each(beside, 'node["highway"="bus_stop"]'),
    each(beside, 'nwr["shop"~"^(supermarket|convenience|bakery)$"]'),
    ');out tags center qt;',
  ].join('');
}

const AREA_KINDS = new Set(['glacier', 'scree', 'bare_rock']);

/** Splits an Overpass answer into ways, areas and places. */
export function parseCorridor(body: unknown): { ways: MappedWay[]; areas: MappedArea[]; places: MappedPlace[] } {
  if (!isRecord(body) || !Array.isArray(body['elements'])) throw new Error('Overpass: Antwort ohne elements');
  const ways: MappedWay[] = [];
  const areas: MappedArea[] = [];
  const places: MappedPlace[] = [];
  for (const element of body['elements'].filter(isRecord)) {
    const tags = (isRecord(element['tags']) ? element['tags'] : {}) as Record<string, string>;
    const ref = `${String(element['type'])}/${String(element['id'])}`;
    const natural = tags['natural'] ?? '';
    if (AREA_KINDS.has(natural) && (element['type'] === 'way' || element['type'] === 'relation') && element['center'] === undefined) {
      const kind = natural as MappedArea['kind'];
      const name = tags['name'] ?? null;
      if (element['type'] === 'way') {
        const ring = wayGeometry(element['geometry']);
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (ring.length > 3 && first && last && first[0] === last[0] && first[1] === last[1]) areas.push({ ref, kind, name, polygons: [[ring]] });
      } else if (Array.isArray(element['members'])) {
        const members = element['members'].filter(isRecord);
        const outers = stitch(members.filter((m) => m['role'] !== 'inner').map((m) => wayGeometry(m['geometry'])));
        const inners = stitch(members.filter((m) => m['role'] === 'inner').map((m) => wayGeometry(m['geometry'])));
        if (outers.length > 0) areas.push({ ref, kind, name, polygons: outers.map((outer) => [outer, ...inners]) });
      }
      continue;
    }
    if (element['type'] === 'way' && Array.isArray(element['geometry']) && tags['highway'] !== undefined) {
      ways.push({ ref, tags, line: wayGeometry(element['geometry']) });
      continue;
    }
    const center = isRecord(element['center']) ? element['center'] : element;
    const lon = Number(center['lon']);
    const lat = Number(center['lat']);
    if (Number.isFinite(lon) && Number.isFinite(lat)) places.push({ ref, position: [lon, lat], tags });
  }
  return { ways, areas, places };
}

interface Cached<T> {
  at: number;
  value: Promise<T>;
}
const CACHE_MS = 30 * 60_000;
const mapCache = new Map<string, Cached<MapData>>();

function remember<T>(cache: Map<string, Cached<T>>, key: string, now: number, limit: number, load: () => Promise<T>, keep: (value: T) => boolean): Promise<T> {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const value = load();
  cache.set(key, { at: now, value });
  void value.then((result) => {
    if (!keep(result)) cache.delete(key);
  });
  while (cache.size > limit) cache.delete(cache.keys().next().value as string);
  return value;
}

/**
 * Recent good answers by area. The planner map asks for a variant as one
 * line, the saved tour asks per day: different queries for the same corridor.
 * When every server fails, an answer from the last 30 minutes that covers the
 * same area is used instead of leaving the tour unchecked.
 */
const recentGood: { bbox: [number, number, number, number]; at: number; data: MapData }[] = [];
const COVER_TOLERANCE_DEG = 0.002;

function coveringAnswer(bbox: [number, number, number, number], now: number): MapData | undefined {
  const [w, s, e, n] = bbox;
  return recentGood.find(
    (entry) =>
      now - entry.at < CACHE_MS &&
      entry.bbox[0] <= w + COVER_TOLERANCE_DEG &&
      entry.bbox[1] <= s + COVER_TOLERANCE_DEG &&
      entry.bbox[2] >= e - COVER_TOLERANCE_DEG &&
      entry.bbox[3] >= n - COVER_TOLERANCE_DEG,
  )?.data;
}

async function fetchMapData(deps: EnrichDeps, lines: readonly Position[][]): Promise<MapData> {
  const bbox = bboxOf(lines.flat()) as [number, number, number, number];
  const data = await askOverpass(deps, lines);
  if (!('error' in data)) {
    recentGood.unshift({ bbox, at: deps.now(), data });
    recentGood.splice(20);
    return data;
  }
  return coveringAnswer(bbox, deps.now()) ?? data;
}

/** Asks each Overpass server in turn within the budget; the first usable answer wins. */
async function askOverpass(deps: EnrichDeps, lines: readonly Position[][]): Promise<MapData> {
  const query = corridorQuery(lines);
  const key = createHash('sha256').update(query).digest('hex');
  const recent = mapFailures.get(key);
  if (recent && deps.now() < recent.until) return recent.result;
  const [w, s, e, n] = bboxOf(lines.flat());
  const preferred = process.env['WANDER_OVERPASS_URL'];
  const endpoints = [...new Set([...(preferred ? [preferred] : []), ...overpassEndpoints([w, s, e, n])])];
  return remember(mapCache, key, deps.now(), 40, async () => {
    const budget = AbortSignal.timeout(deps.timeoutMs);
    const stop = new AbortController();
    const errors: string[] = [];
    // Hedged: the next server is asked only when the earlier ones have not answered within a few seconds.
    // A server that fails outright hands over at once: attempt i starts after i hedges or once all before it failed.
    let failed = 0;
    const waiting: (() => void)[] = [];
    const wake = () => waiting.splice(0).forEach((resolve) => resolve());
    stop.signal.addEventListener('abort', wake);
    const turn = (i: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, i * HEDGE_MS);
        const check = () => {
          if (failed >= i || stop.signal.aborted) {
            clearTimeout(timer);
            resolve();
          } else waiting.push(check);
        };
        check();
      });
    const attempts = endpoints.map(async (endpoint, i) => {
      await turn(i);
      if (stop.signal.aborted || budget.aborted) throw new Error('nicht gefragt');
      try {
        const response = await deps.fetch(endpoint, {
          method: 'POST',
          headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.any([budget, stop.signal]),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const parsed = parseCorridor(await response.json());
        stop.abort();
        return parsed;
      } catch (error) {
        if (!stop.signal.aborted) errors.push(`${new URL(endpoint).host}: ${budget.aborted ? 'Zeitüberschreitung' : message(error)}`);
        failed += 1;
        wake();
        throw error;
      }
    });
    try {
      return await Promise.any(attempts);
    } catch {
      const result = { error: errors.length > 0 ? errors.join('; ') : 'Zeitbudget aufgebraucht' };
      mapFailures.delete(key);
      mapFailures.set(key, { until: deps.now() + FAILURE_RETRY_MS, result });
      if (mapFailures.size > 40) mapFailures.delete(mapFailures.keys().next().value!);
      return result;
    }
  }, (result) => !('error' in result));
}

// --- Elevation tiles ----------------------------------------------------------

const tileCache = new Map<string, Cached<Float32Array | null>>();

async function loadTile(deps: EnrichDeps, x: number, y: number, signal: AbortSignal): Promise<Float32Array | null> {
  return remember(tileCache, `${DEM_ZOOM}/${x}/${y}`, deps.now(), 160, async () => {
    try {
      const response = await deps.fetch(DEM_TILE_URL(DEM_ZOOM, x, y), { headers: UA, signal });
      if (!response.ok) return null;
      const image = decodePng(new Uint8Array(await response.arrayBuffer()));
      if (image.width !== DEM_SIZE || image.height !== DEM_SIZE || image.channels < 3) return null;
      const heights = new Float32Array(DEM_SIZE * DEM_SIZE);
      for (let i = 0; i < heights.length; i += 1) {
        const p = i * image.channels;
        heights[i] = terrariumHeight(image.data[p] as number, image.data[p + 1] as number, image.data[p + 2] as number);
      }
      return heights;
    } catch {
      return null;
    }
  }, (tile) => tile !== null);
}

async function pool<T>(items: readonly T[], width: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) await run(items[next++] as T);
  }));
}

/** Slopes at the terrain sample points of each line, keyed by stage id. */
async function fetchSlopes(deps: EnrichDeps, lines: readonly { stageId: string; coordinates: Position[] }[], winter: boolean): Promise<SlopeData> {
  const signal = AbortSignal.timeout(deps.timeoutMs);
  const samples = lines.map((line) => ({ stageId: line.stageId, points: terrainSamples(line.coordinates).map((sample) => sample.position) }));
  const probesFor = (point: Position) => winter ? [point, ...slopeProbes(point, 40)] : [point];
  const needed = tilesFor(samples.flatMap((entry) => entry.points.flatMap(probesFor)), DEM_ZOOM, DEM_SIZE);
  if (needed.length > 400) return { error: `Route zu lang für die Hangprüfung (${needed.length} Kacheln)` };
  const tiles = new Map<string, Float32Array>();
  await pool(needed, 8, async ({ x, y }) => {
    const tile = await loadTile(deps, x, y, signal);
    if (tile) tiles.set(`${x}/${y}`, tile);
  });
  if (tiles.size === 0) return { error: signal.aborted ? 'Zeitüberschreitung' : 'keine Kachel erreichbar' };
  const pixel = (px: number, py: number): number | null => {
    const tile = tiles.get(`${Math.floor(px / DEM_SIZE)}/${Math.floor(py / DEM_SIZE)}`);
    if (!tile) return null;
    const ix = ((px % DEM_SIZE) + DEM_SIZE) % DEM_SIZE;
    const iy = ((py % DEM_SIZE) + DEM_SIZE) % DEM_SIZE;
    return tile[iy * DEM_SIZE + ix] ?? null;
  };
  const slopes: Record<string, (number | null)[]> = {};
  for (const entry of samples) {
    slopes[entry.stageId] = entry.points.map((point) => {
      const values = probesFor(point).map((probe) => slopeAt(probe, DEM_ZOOM, DEM_SIZE, pixel));
      if (values.some((value) => value === null)) return null;
      return Math.round(Math.max(...values as number[]) * 10) / 10;
    });
  }
  const lat = samples[0]?.points[0]?.[1] ?? 46;
  return { slopes, resolutionM: pixelSizeM(lat, DEM_ZOOM, DEM_SIZE) };
}

// --- Entry points -------------------------------------------------------------

/** Forgets cached map answers and tiles (tests, or after a provider outage). */
export function clearEnrichCaches(): void {
  mapCache.clear();
  mapFailures.clear();
  recentGood.splice(0);
  tileCache.clear();
}

export interface EnrichTiming {
  mapMs: number;
  demMs: number;
  mapStatus: 'ok' | 'unavailable';
  demStatus: 'ok' | 'unavailable';
}

/** The latest timings, for logs and the delivery report. */
export let lastEnrichTiming: EnrichTiming | null = null;

async function gather(deps: EnrichDeps, lines: { stageId: string; coordinates: Position[] }[], winter = false): Promise<EnrichmentData> {
  const started = Date.now();
  const timed = <T,>(work: Promise<T>) => work.then((value) => ({ value, ms: Date.now() - started }));
  const [map, dem] = await Promise.all([
    timed(fetchMapData(deps, lines.map((line) => line.coordinates)).catch((error: unknown): MapData => ({ error: message(error) }))),
    timed(fetchSlopes(deps, lines, winter).catch((error: unknown): SlopeData => ({ error: message(error) }))),
  ]);
  lastEnrichTiming = {
    mapMs: map.ms,
    demMs: dem.ms,
    mapStatus: 'error' in map.value ? 'unavailable' : 'ok',
    demStatus: 'error' in dem.value ? 'unavailable' : 'ok',
  };
  console.info(`[enrich] Overpass ${lastEnrichTiming.mapStatus} in ${map.ms} ms, Höhenmodell ${lastEnrichTiming.demStatus} in ${dem.ms} ms`);
  return { checkedAtMs: deps.now(), map: map.value, dem: dem.value };
}

/**
 * The tour with terrain hazards and places along every stage. Never throws:
 * a failed source is recorded as unavailable, and if the result would not
 * validate the tour is returned unchanged.
 */
export async function enrichTour(tour: Tour, deps: EnrichDeps): Promise<Tour> {
  try {
    const lines = tour.stages.map((stage) => stage.geometry.coordinates);
    const [data, peaks] = await Promise.all([
      gather(deps, tour.stages.map((stage) => ({ stageId: stage.id, coordinates: stage.geometry.coordinates })), tour.winter === true),
      // summits in view, stored beside the contract for the companion (read by @wander/offline as `landmarks`)
      fetchViewPeaks(deps, [...new Set([...(process.env['WANDER_OVERPASS_URL'] ? [process.env['WANDER_OVERPASS_URL']] : []), ...overpassEndpoints(bboxOf(lines.flat()))])], lines, PLACES_EVIDENCE).catch(() => null),
    ]);
    const enriched = enrichWith(tour, data);
    const check = parseTour(JSON.parse(JSON.stringify(enriched)));
    if (check.outcome === 'invalid' || check.outcome === 'incompatible') {
      console.warn('[enrich] result does not validate, tour left unchanged');
      return tour;
    }
    return peaks?.length ? ({ ...enriched, landmarks: peaks } as Tour) : enriched;
  } catch (error) {
    console.warn('[enrich] failed, tour left unchanged:', message(error));
    return tour;
  }
}

/** Hazards and places for a raw planner line, before a tour exists. Same sources and rules as `enrichTour`. */
export async function annotateLine(coordinates: Position[], deps: EnrichDeps): Promise<LineAnnotation> {
  const data = await gather(deps, [{ stageId: LINE_STAGE_ID, coordinates }]);
  return annotateWith(coordinates, data);
}
