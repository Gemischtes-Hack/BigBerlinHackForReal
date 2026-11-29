import type { Position, Tour } from '@wander/contracts';
import type { Band, BulletinEntry, BulletinInput, BulletinRegion } from '@wander/forecast';
import { fullCoverage, toInstant } from '@wander/forecast';
import { ProviderError } from './open-meteo.ts';
import type { Fetch } from './open-meteo.ts';

/** SLF avalanche bulletin, CAAML v6 as GeoJSON with region geometry. */
export const SLF_BULLETIN_URL = 'https://aws.slf.ch/api/bulletin/caaml/de/geojson';

const LEVELS: Record<string, number> = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * CAAML elevation bounds are metres as strings, or "treeline". A bound that is
 * not a number is dropped, which widens the band: the conservative reading.
 */
function band(value: unknown): Band | null {
  if (!isRecord(value)) return null;
  const metres = (bound: unknown): number | null => {
    const n = typeof bound === 'string' || typeof bound === 'number' ? Number(bound) : Number.NaN;
    return Number.isFinite(n) ? n : null;
  };
  const lowerM = metres(value['lowerBound']);
  const upperM = metres(value['upperBound']);
  return lowerM === null && upperM === null ? null : { lowerM, upperM };
}

function polygons(geometry: unknown): Position[][][] {
  if (!isRecord(geometry)) return [];
  const coordinates = geometry['coordinates'];
  if (geometry['type'] === 'Polygon') return [coordinates as Position[][]];
  if (geometry['type'] === 'MultiPolygon') return coordinates as Position[][][];
  return [];
}

function bbox(tour: Tour): [number, number, number, number] {
  const positions = tour.stages.flatMap((stage) => stage.profile.map((sample) => sample.position));
  const lons = positions.map((p) => p[0]);
  const lats = positions.map((p) => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

function touches(polys: Position[][][], box: [number, number, number, number]): boolean {
  return polys.some((polygon) => {
    const ring = polygon[0];
    if (ring === undefined || ring.length === 0) return false;
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    return Math.min(...lons) <= box[2] && Math.max(...lons) >= box[0] && Math.min(...lats) <= box[3] && Math.max(...lats) >= box[1];
  });
}

/** Keeps only the bulletin features whose region touches the tour, for recording and for speed. */
export function featuresNearTour(body: unknown, tour: Tour): unknown {
  if (!isRecord(body) || !Array.isArray(body['features'])) throw new ProviderError('SLF: features missing');
  const box = bbox(tour);
  return { ...body, features: body['features'].filter((f) => isRecord(f) && touches(polygons(f['geometry']), box)) };
}

export interface SlfIdentity {
  idSuffix?: string;
  providerName?: string;
  detail?: string | null;
}

export function parseSlf(body: unknown, tour: Tour, checkedAtMs: number, identity: SlfIdentity = {}): BulletinInput {
  if (!isRecord(body) || !Array.isArray(body['features'])) throw new ProviderError('SLF: features missing');
  const box = bbox(tour);
  const entries: BulletinEntry[] = [];
  for (const [index, feature] of body['features'].entries()) {
    if (!isRecord(feature) || !isRecord(feature['properties'])) throw new ProviderError(`SLF: feature ${index} malformed`);
    const properties = feature['properties'];
    const ratings = properties['dangerRatings'];
    // Regions without a rating (e.g. no snow) carry no bulletin.
    if (!Array.isArray(ratings)) continue;
    const polys = polygons(feature['geometry']);
    if (!touches(polys, box)) continue;
    const valid = properties['validTime'];
    if (!isRecord(valid)) throw new ProviderError(`SLF: feature ${index} without validTime`);
    const validFromMs = Date.parse(String(valid['startTime']));
    const validUntilMs = Date.parse(String(valid['endTime']));
    if (!Number.isFinite(validFromMs) || !Number.isFinite(validUntilMs)) {
      throw new ProviderError(`SLF: feature ${index} has an invalid validTime`);
    }
    const regionList = Array.isArray(properties['regions']) ? properties['regions'] : [];
    const regions: BulletinRegion[] = regionList.filter(isRecord).map((region) => ({
      id: String(region['regionID']),
      name: String(region['name']),
      polygons: polys,
    }));
    const parsedRatings = ratings
      .filter(isRecord)
      .map((rating) => ({ level: LEVELS[String(rating['mainValue'])] ?? 0, band: band(rating['elevation']) }))
      .filter((rating) => rating.level > 0);
    const problems = (Array.isArray(properties['avalancheProblems']) ? properties['avalancheProblems'] : [])
      .filter(isRecord)
      .map((problem) => ({ type: String(problem['problemType']), band: band(problem['elevation']) }));
    entries.push({
      id: String(properties['bulletinID']),
      regions,
      validFromMs,
      validUntilMs,
      ratings: parsedRatings,
      problems,
    });
  }

  const from = Math.min(...entries.map((entry) => entry.validFromMs));
  const until = Math.max(...entries.map((entry) => entry.validUntilMs));
  const base = {
    id: `ev-slf-bulletin${identity.idSuffix === undefined ? '' : `-${identity.idSuffix}`}`,
    kind: 'avalanche_bulletin' as const,
    provider: { id: 'slf', name: identity.providerName ?? 'WSL-Institut für Schnee- und Lawinenforschung SLF' },
    model: null,
    product: 'bulletin' as const,
    synthetic: false,
    checkedAt: toInstant(checkedAtMs),
  };
  if (entries.length === 0) {
    return {
      evidence: {
        ...base,
        coverage: { extent: 'none', intervals: [] },
        status: 'unsupported_region',
        issuedAt: null,
        valid: null,
        detail: 'Das SLF-Bulletin enthält für diese Route keine räumlich passende Meldung. Das sagt nichts über die Schneelage aus.',
      },
      entries,
    };
  }
  return {
    evidence: {
      ...base,
      coverage: fullCoverage(tour),
      status: 'ok',
      issuedAt: toInstant(from),
      valid: { from: toInstant(from), until: toInstant(until) },
      detail: identity.detail ?? 'Gefahrenstufe gilt für alle Expositionen; Hangrichtung wird nicht ausgewertet.',
    },
    entries,
  };
}

export function unavailableBulletin(checkedAtMs: number, reason: string): BulletinInput {
  return {
    evidence: {
      id: 'ev-slf-bulletin',
      kind: 'avalanche_bulletin',
      provider: { id: 'slf', name: 'WSL-Institut für Schnee- und Lawinenforschung SLF' },
      model: null,
      product: 'bulletin',
      synthetic: false,
      checkedAt: toInstant(checkedAtMs),
      coverage: { extent: 'none', intervals: [] },
      status: 'unavailable',
      issuedAt: null,
      valid: null,
      detail: reason,
    },
    entries: [],
  };
}

export async function fetchSlf(
  tour: Tour,
  options: { fetch: Fetch; nowMs: number; timeoutMs?: number },
): Promise<{ input: BulletinInput; body: unknown; failed: boolean }> {
  try {
    const response = await options.fetch(SLF_BULLETIN_URL, { signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
    if (!response.ok) throw new ProviderError(`HTTP ${response.status}`);
    const body = featuresNearTour(await response.json(), tour);
    return { input: parseSlf(body, tour, options.nowMs), body, failed: false };
  } catch (error) {
    const reason =
      error instanceof ProviderError
        ? `Antwort des SLF nicht verwendbar (${error.message}).`
        : 'Das SLF-Lawinenbulletin war beim Abruf nicht erreichbar.';
    return { input: unavailableBulletin(options.nowMs, reason), body: null, failed: true };
  }
}
