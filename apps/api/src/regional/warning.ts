import { inRegion } from '@wander/forecast';
import type { Position, Tour } from '@wander/contracts';
import type { ProviderCheck, RouteBulletinSummary, RouteLine, WarningRegion } from '@wander/regional';
import { bboxOf, lineBbox } from '@wander/regional';
import { ProviderError } from '../providers/open-meteo.ts';
import type { Fetch } from '../providers/open-meteo.ts';
import { SLF_BULLETIN_URL } from '../providers/slf.ts';

/** Euregio Tirol–Südtirol–Trentino bulletin (avalanche.report, CAAML v6 JSON). */
export const ALBINA_BULLETIN_URL = 'https://static.avalanche.report/bulletins/latest/EUREGIO_de_CAAMLv6.json';
/** EAWS micro-region outlines, one file per region. */
export const ALBINA_REGION_FILES: Record<string, string> = {
  'AT-07': 'https://regions.avalanches.org/micro-regions/AT-07_micro-regions.geojson.json',
  'IT-32-BZ': 'https://regions.avalanches.org/micro-regions/IT-32-BZ_micro-regions.geojson.json',
  'IT-32-TN': 'https://regions.avalanches.org/micro-regions/IT-32-TN_micro-regions.geojson.json',
};
export const ALBINA_NAME = 'Euregio avalanche warning service (avalanche.report)';
export const SLF_NAME = 'WSL Institute for Snow and Avalanche Research SLF';

const LEVELS: Record<string, number> = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Official zone of each warning service; Trentino and South Tyrol publish in Italian time. */
export function zoneOf(regionId: string): string {
  if (regionId.startsWith('CH')) return 'Europe/Zurich';
  if (regionId.startsWith('AT')) return 'Europe/Vienna';
  if (regionId.startsWith('IT')) return 'Europe/Rome';
  return 'UTC';
}

export function polygons(geometry: unknown): Position[][][] {
  if (!isRecord(geometry)) return [];
  if (geometry['type'] === 'Polygon') return [geometry['coordinates'] as Position[][]];
  if (geometry['type'] === 'MultiPolygon') return geometry['coordinates'] as Position[][][];
  return [];
}

function touches(polys: Position[][][], box: [number, number, number, number]): boolean {
  return polys.some((polygon) => {
    const ring = polygon[0] ?? [];
    if (ring.length === 0) return false;
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    return Math.min(...lons) <= box[2] && Math.max(...lons) >= box[0] && Math.min(...lats) <= box[3] && Math.max(...lats) >= box[1];
  });
}

/** Keeps only GeoJSON features near the line, so recordings stay small. */
export function nearLine(body: unknown, line: RouteLine): unknown {
  if (!isRecord(body) || !Array.isArray(body['features'])) throw new ProviderError('features missing');
  const box = lineBbox(line);
  return { ...body, features: body['features'].filter((f) => isRecord(f) && touches(polygons(f['geometry']), box)) };
}

function maxLevel(ratings: unknown): number {
  if (!Array.isArray(ratings)) return 0;
  return Math.max(0, ...ratings.filter(isRecord).map((rating) => LEVELS[String(rating['mainValue'])] ?? 0));
}

function validity(valid: unknown): [number, number] {
  if (!isRecord(valid)) throw new ProviderError('validTime missing');
  const from = Date.parse(String(valid['startTime']));
  const until = Date.parse(String(valid['endTime']));
  if (!Number.isFinite(from) || !Number.isFinite(until)) throw new ProviderError('validTime invalid');
  return [from, until];
}

/** SLF GeoJSON: each feature is one bulletin with its own region outline. */
export function slfRegions(body: unknown): WarningRegion[] {
  if (!isRecord(body) || !Array.isArray(body['features'])) throw new ProviderError('SLF: features missing');
  const out: WarningRegion[] = [];
  for (const feature of body['features']) {
    if (!isRecord(feature) || !isRecord(feature['properties'])) continue;
    const p = feature['properties'];
    const level = maxLevel(p['dangerRatings']);
    if (level === 0) continue;
    const [validFromMs, validUntilMs] = validity(p['validTime']);
    const regions = (Array.isArray(p['regions']) ? p['regions'] : []).filter(isRecord);
    const first = regions[0];
    out.push({
      providerId: 'slf',
      providerName: SLF_NAME,
      regionId: String(first?.['regionID'] ?? p['bulletinID']),
      regionName: regions.map((r) => String(r['name'])).slice(0, 3).join(', ') + (regions.length > 3 ? ' …' : ''),
      timeZone: 'Europe/Zurich',
      polygons: polygons(feature['geometry']),
      validFromMs,
      validUntilMs,
      maxLevel: level,
      sourceUrl: SLF_BULLETIN_URL,
    });
  }
  return out;
}

/** ALBINA CAAML: bulletins name micro-region ids; outlines come from the EAWS region files. */
export function albinaRegions(bulletins: unknown, outlines: readonly unknown[]): WarningRegion[] {
  if (!isRecord(bulletins) || !Array.isArray(bulletins['bulletins'])) throw new ProviderError('ALBINA: bulletins missing');
  const shapes = new Map<string, Position[][][]>();
  for (const outline of outlines) {
    if (!isRecord(outline) || !Array.isArray(outline['features'])) continue;
    for (const feature of outline['features']) {
      if (!isRecord(feature) || !isRecord(feature['properties'])) continue;
      if (feature['properties']['end_date'] !== null && feature['properties']['end_date'] !== undefined) continue;
      shapes.set(String(feature['properties']['id']), polygons(feature['geometry']));
    }
  }
  const out: WarningRegion[] = [];
  for (const bulletin of bulletins['bulletins']) {
    if (!isRecord(bulletin)) continue;
    const level = maxLevel(bulletin['dangerRatings']);
    if (level === 0) continue;
    const [validFromMs, validUntilMs] = validity(bulletin['validTime']);
    for (const region of (Array.isArray(bulletin['regions']) ? bulletin['regions'] : []).filter(isRecord)) {
      const id = String(region['regionID']);
      const shape = shapes.get(id);
      if (shape === undefined) continue;
      out.push({
        providerId: 'albina',
        providerName: ALBINA_NAME,
        regionId: id,
        regionName: String(region['name']),
        timeZone: zoneOf(id),
        polygons: shape,
        validFromMs,
        validUntilMs,
        maxLevel: level,
        sourceUrl: ALBINA_BULLETIN_URL,
      });
    }
  }
  return out;
}

export interface RawWarning {
  slf: unknown | null;
  albina: { bulletins: unknown; outlines: unknown[] } | null;
  errors: { slf: string | null; albina: string | null };
}

async function getJson(fetch: Fetch, url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new ProviderError(`HTTP ${response.status}`);
  return response.json();
}

const reason = (error: unknown): string => (error instanceof ProviderError ? error.message : 'unreachable');

/** Fetches both services; each keeps its own failure. Outlines are trimmed to the line. */
export async function fetchWarning(fetch: Fetch, line: RouteLine): Promise<RawWarning> {
  const [slf, albina] = await Promise.allSettled([
    getJson(fetch, SLF_BULLETIN_URL).then((body) => nearLine(body, line)),
    Promise.all([
      getJson(fetch, ALBINA_BULLETIN_URL),
      Promise.all(Object.values(ALBINA_REGION_FILES).map((url) => getJson(fetch, url).then((body) => nearLine(body, line)))),
    ]).then(([bulletins, outlines]) => ({ bulletins, outlines })),
  ]);
  return {
    slf: slf.status === 'fulfilled' ? slf.value : null,
    albina: albina.status === 'fulfilled' ? albina.value : null,
    errors: {
      slf: slf.status === 'rejected' ? reason(slf.reason) : null,
      albina: albina.status === 'rejected' ? reason(albina.reason) : null,
    },
  };
}

export function warningChecks(raw: RawWarning, checkedAtMs: number): ProviderCheck[] {
  const check = (
    providerId: 'slf' | 'albina',
    providerName: string,
    sourceUrl: string,
    error: string | null,
    parse: () => WarningRegion[],
  ): ProviderCheck => {
    if (error !== null) return { providerId, providerName, status: 'unavailable', checkedAtMs, sourceUrl, detail: error, regions: [] };
    try {
      return { providerId, providerName, status: 'ok', checkedAtMs, sourceUrl, detail: null, regions: parse() };
    } catch (e) {
      return { providerId, providerName, status: 'unavailable', checkedAtMs, sourceUrl, detail: reason(e), regions: [] };
    }
  };
  return [
    check('slf', SLF_NAME, SLF_BULLETIN_URL, raw.errors.slf, () => slfRegions(raw.slf)),
    check('albina', ALBINA_NAME, ALBINA_BULLETIN_URL, raw.errors.albina, () =>
      raw.albina === null ? [] : albinaRegions(raw.albina.bulletins, raw.albina.outlines),
    ),
  ];
}

const albinaCache = new WeakMap<Fetch, { at: number; regions: Promise<WarningRegion[]> }>();

/** Official regional levels as context. The detailed start rule keeps its separate elevation and timing assessment. */
export async function routeAlbina(fetch: Fetch, tour: Tour, nowMs: number): Promise<RouteBulletinSummary> {
  const base = { providerName: ALBINA_NAME, sourceUrl: 'https://avalanche.report/', checkedAt: new Date(nowMs).toISOString() };
  const [west, south, east, north] = bboxOf(tour.stages.flatMap((stage) => stage.profile.map(({ position }) => position)));
  if (east < 10 || west > 13.5 || south > 48 || north < 45.5) return { ...base, status: 'unsupported_region', stages: [] };
  if (Date.parse(tour.stages[0]?.departureAt ?? tour.generatedAt) > nowMs + 3 * 86_400_000) {
    return { ...base, status: 'not_checked', stages: [] };
  }
  let cached = albinaCache.get(fetch);
  if (!cached || nowMs - cached.at >= 10 * 60_000) {
    const regions = Promise.all([
      getJson(fetch, ALBINA_BULLETIN_URL),
      Promise.all(Object.values(ALBINA_REGION_FILES).map((url) => getJson(fetch, url))),
    ]).then(([warnings, shapes]) => albinaRegions(warnings, shapes));
    cached = { at: nowMs, regions };
    albinaCache.set(fetch, cached);
  }
  try {
    const regions = await cached.regions;
    const stages = tour.stages.flatMap((stage) => {
      const departure = Date.parse(stage.departureAt);
      const arrival = Date.parse(stage.arrivalAt);
      const applicable = regions.filter((region) => region.validFromMs <= arrival && region.validUntilMs > departure &&
        stage.profile.some(({ position }) => inRegion(position, { id: region.regionId, name: region.regionName, polygons: region.polygons })));
      applicable.sort((a, b) => b.maxLevel - a.maxLevel);
      const first = applicable[0];
      return first ? [{ id: stage.id, maxLevel: first.maxLevel, validFrom: new Date(first.validFromMs).toISOString(), validUntil: new Date(first.validUntilMs).toISOString() }] : [];
    });
    return { ...base, checkedAt: new Date(cached.at).toISOString(), status: stages.length ? 'ok' : 'not_checked', stages };
  } catch {
    return { ...base, status: 'unavailable', stages: [] };
  }
}
