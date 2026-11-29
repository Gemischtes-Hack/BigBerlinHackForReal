import { buildTimeline, toInstant, type LocalWeather, type TimelineOptions } from '@wander/forecast';
import type { Tour } from '@wander/contracts';
import { z } from 'zod';
import type { Fetch } from './open-meteo.ts';

const period = z.object({ summary: z.object({ symbol_code: z.string() }) });
const responseSchema = z.object({
  properties: z.object({
    meta: z.object({ updated_at: z.string().datetime() }),
    timeseries: z.array(z.object({
      time: z.string().datetime(),
      data: z.object({
        instant: z.object({ details: z.object({ air_temperature: z.number(), wind_speed: z.number() }) }),
        next_1_hours: period.optional(),
        next_6_hours: period.optional(),
      }),
    })),
  }),
});
type Forecast = z.infer<typeof responseSchema>['properties'];
const HOUR = 3_600_000;
const DEFAULT_CACHE_MS = 15 * 60_000;
const HORIZON = 10 * 24 * HOUR;

export function metNorway(fetch: Fetch, userAgent = process.env['MET_WEATHER_USER_AGENT'] || 'Wander-BigBerlinHackForReal/1.0 (hiking route forecast)') {
  const cache = new Map<string, { until: number; work: Promise<Forecast | null> }>();
  let cooldownUntil = 0;
  async function load(query: string, now: number): Promise<Forecast | null> {
    const cached = cache.get(query);
    if (cached && cached.until > now) return cached.work;
    if (cooldownUntil > now) return null;
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    const entry: { until: number; work: Promise<Forecast | null> } = {
      until: now + HOUR,
      work: Promise.resolve().then(async () => {
        try {
          const response = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?${query}`, {
            signal: AbortSignal.timeout(4500),
            headers: { 'User-Agent': userAgent, Accept: 'application/geo+json' },
          });
          if (!response.ok) {
            const retry = response.headers?.get('retry-after');
            if (response.status === 429 || response.status === 503) {
              cooldownUntil = Math.max(cooldownUntil, now + 60_000, retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? '') || 0);
            }
            entry.until = now + 60_000;
            return null;
          }
          entry.until = Math.max(now, Date.parse(response.headers?.get('expires') ?? '') || now + DEFAULT_CACHE_MS);
          const parsed = responseSchema.safeParse(await response.json());
          return parsed.success ? parsed.data.properties : null;
        } catch {
          entry.until = now + 60_000;
          return null;
        }
      }),
    };
    cache.set(query, entry);
    return entry.work;
  }

  return async (tour: Tour, options: TimelineOptions, now: number): Promise<LocalWeather[]> => {
    const timeline = buildTimeline(tour, options);
    const targets = timeline.stages.filter((stage) => stage.arrivalMs >= now && stage.departureMs < now + HORIZON);
    const readings = await Promise.all(targets.slice(0, 4).map(async (stage): Promise<LocalWeather | null> => {
      const points = timeline.points.slice(stage.from, stage.to).filter((point) => point.atMs >= now && point.atMs < now + HORIZON);
      const steep = tour.hazards.filter((hazard) => hazard.stageId === stage.stageId && hazard.category === 'steep_trail' && hazard.evidenceIds.includes('terrain-dem'));
      const anchor = points.find((point) => steep.some((hazard) => hazard.fromM <= point.distanceM && hazard.toM >= point.distanceM))
        ?? points[Math.floor(points.length / 2)];
      if (!anchor) return null;
      const [lon, lat] = anchor.position;
      const altitude = Math.round(anchor.elevationM);
      const forecast = await load(`lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&altitude=${altitude}`, now);
      if (!forecast) return null;
      const issuedAt = Date.parse(forecast.meta.updated_at);
      if (now - issuedAt > 12 * HOUR) return null;
      const slot = forecast.timeseries.findLast((series) => Date.parse(series.time) <= anchor.atMs);
      if (!slot) return null;
      const { instant, next_1_hours, next_6_hours } = slot.data;
      const from = Date.parse(slot.time);
      const until = from + (next_1_hours ? HOUR : next_6_hours ? 6 * HOUR : 0);
      if (anchor.atMs >= until) return null;
      const symbol = (next_1_hours ?? next_6_hours)?.summary.symbol_code;
      return {
        stageId: stage.stageId, distanceM: anchor.distanceM, issuedAt: toInstant(issuedAt), from: toInstant(from), until: toInstant(until),
        temperatureC: instant.details.air_temperature, windKmh: instant.details.wind_speed * 3.6,
        snow: symbol ? /snow|sleet/.test(symbol) : null,
      };
    }));
    return readings.filter((reading) => reading !== null);
  };
}
