// The forecast stored with the tour, read per point along the route: each
// point keeps every model's values apart (never blended), with source and issue time.
import type { Evidence, Instant, Tour, WeatherSnapshot } from '@wander/contracts';
import { storedValuesUsable } from '../source-limits.ts';

export interface PointModel {
  evidenceId: string;
  model: string;
  ensemble: boolean;
  issuedAt: Instant | null;
  checkedAt: Instant;
  temperatureC: number;
  windKmh: number;
  windType: WeatherSnapshot['windType'];
  precipitationMmPerH: number | null;
}

export interface WeatherPoint {
  stageId: string;
  distanceM: number;
  /** Kilometre along the whole tour. */
  km: number;
  /** Planned passing time the forecast was read for. */
  at: Instant;
  models: PointModel[];
}

const usable = (source: Evidence | undefined, now: Instant): source is Evidence =>
  Boolean(source && (source.status === 'ok' || source.status === 'stale') && storedValuesUsable(source, now));

/** The stored forecast points of a tour, ordered along the route; empty when none is saved or usable. */
export function weatherPoints(tour: Tour, stageStartKm: readonly number[], now: Instant): WeatherPoint[] {
  const byKey = new Map<string, WeatherPoint>();
  for (const sample of tour.weatherSnapshots ?? []) {
    const source = tour.evidence.find(({ id }) => id === sample.evidenceId);
    if (!usable(source, now)) continue;
    const stageIndex = tour.stages.findIndex(({ id }) => id === sample.stageId);
    if (stageIndex < 0) continue;
    const key = `${sample.stageId}@${sample.distanceM}`;
    let point = byKey.get(key);
    if (!point) {
      point = {
        stageId: sample.stageId,
        distanceM: sample.distanceM,
        km: (stageStartKm[stageIndex] ?? 0) + sample.distanceM / 1000,
        at: sample.at,
        models: [],
      };
      byKey.set(key, point);
    }
    if (point.models.some(({ evidenceId }) => evidenceId === sample.evidenceId)) continue;
    point.models.push({
      evidenceId: sample.evidenceId,
      model: source.model?.name ?? source.provider.name,
      ensemble: source.product === 'ensemble',
      issuedAt: source.issuedAt,
      checkedAt: source.checkedAt,
      temperatureC: sample.temperatureC,
      windKmh: sample.windKmh,
      windType: sample.windType,
      precipitationMmPerH: sample.precipitationMmPerH,
    });
  }
  return [...byKey.values()].sort((a, b) => a.km - b.km);
}

/** The point nearest a kilometre. */
export function nearestPoint(points: readonly WeatherPoint[], km: number): WeatherPoint | undefined {
  return points.reduce<WeatherPoint | undefined>((best, point) => (!best || Math.abs(point.km - km) < Math.abs(best.km - km) ? point : best), undefined);
}

/**
 * The next key point ahead: the first named place (hut, pass) that has a stored
 * forecast point within `nameKm`, else the next forecast point ahead.
 */
export function nextKeyPoint(
  points: readonly WeatherPoint[],
  km: number,
  named: readonly { label: string; km: number; rank?: number }[],
  nameKm = 0.3,
): { point: WeatherPoint; name: string | null } | undefined {
  const ahead = points.filter((point) => point.km >= km - 0.05);
  for (const place of [...named].filter((entry) => entry.km >= km).sort((a, b) => a.km - b.km)) {
    const point = nearestPoint(ahead, place.km);
    if (point && Math.abs(point.km - place.km) <= nameKm) return { point, name: nameAt(point, named, nameKm) ?? place.label };
  }
  const point = ahead[0];
  return point ? { point, name: null } : undefined;
}

/** The name of a place at a forecast point, if one lies within `nameKm`; a lower `rank` (a pass) wins. */
export function nameAt(point: WeatherPoint, named: readonly { label: string; km: number; rank?: number }[], nameKm = 0.3): string | null {
  const near = named
    .map((place) => ({ place, d: Math.abs(place.km - point.km) }))
    .filter(({ d }) => d <= nameKm)
    .sort((a, b) => (a.place.rank ?? 0) - (b.place.rank ?? 0) || a.d - b.d)[0];
  return near?.place.label ?? null;
}
