import type { Tour } from '@wander/contracts';
import { localDate, SEASONAL_PERIOD, seasonalSummary, type HistoricalDay, type SeasonalOutlook } from '@wander/forecast';
import { openMeteoUrl, type Fetch } from './open-meteo.ts';

const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const variables = { temperature_2m_min: '°C', temperature_2m_max: '°C', rain_sum: 'mm', snowfall_sum: 'cm' } as const;
const requests = new WeakMap<Fetch, Map<string, Promise<HistoricalDay[]>>>();
const cooldown = new WeakMap<Fetch, number>();

function series(raw: unknown): HistoricalDay[] {
  const { daily, daily_units } = (raw ?? {}) as { daily?: Record<string, unknown>; daily_units?: Record<string, string> };
  if (!daily || !daily_units || !Array.isArray(daily.time) || Object.entries(variables).some(([key, unit]) => daily_units[key] !== unit || !Array.isArray(daily[key]))) {
    throw new Error('ERA5-Datensatz oder Einheiten fehlen');
  }
  const measure = (key: string, index: number) => {
    const value: unknown = (daily[key] as unknown[])[index];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  return daily.time.flatMap((date: unknown, index: number) =>
    typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ? [] : [{
      date,
      lowC: measure('temperature_2m_min', index),
      highC: measure('temperature_2m_max', index),
      rainMm: measure('rain_sum', index),
      snowCm: measure('snowfall_sum', index),
    }],
  );
}

function history(fetch: Fetch, nowMs: number, longitude: number, latitude: number, elevationM: number, timeZone: string) {
  const rounded = (degrees: number) => (Math.round(degrees * 4) / 4).toFixed(2);
  const params = new URLSearchParams({
    longitude: rounded(longitude), latitude: rounded(latitude), elevation: String(Math.round(elevationM / 100) * 100), timezone: timeZone,
    start_date: SEASONAL_PERIOD.from, end_date: SEASONAL_PERIOD.until, models: 'era5', daily: Object.keys(variables).join(','),
  });
  const url = openMeteoUrl(ARCHIVE, params);
  const cache = requests.get(fetch) ?? new Map<string, Promise<HistoricalDay[]>>();
  requests.set(fetch, cache);
  const cached = cache.get(url);
  if (cached) return cached;
  const result = (async () => {
    if ((cooldown.get(fetch) ?? 0) > nowMs) throw new Error('Archivabruf vorübergehend begrenzt');
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (response.status === 429) cooldown.set(fetch, nowMs + 300_000);
    if (!response.ok) throw new Error('Archivabruf fehlgeschlagen');
    return series(await response.json());
  })();
  cache.set(url, result);
  void result.catch(() => { if (cache.get(url) === result) cache.delete(url); });
  if (cache.size > 32) cache.delete(cache.keys().next().value!);
  return result;
}

export async function seasonalForTour(tour: Tour, fetch: Fetch, nowMs: number): Promise<SeasonalOutlook> {
  const stages: SeasonalOutlook['stages'] = [];
  const deadline = Date.now() + 20_000;
  for (const stage of tour.stages) {
    const high = stage.profile.reduce((a, b) => b.elevationM > a.elevationM ? b : a);
    const [longitude, latitude] = high.position;
    const date = localDate(Date.parse(stage.departureAt), tour.timeZone);
    const days = Date.now() < deadline ? await history(fetch, nowMs, longitude, latitude, high.elevationM, tour.timeZone).catch(() => []) : [];
    stages.push({ id: stage.id, date, elevationM: Math.round(high.elevationM / 100) * 100, summary: seasonalSummary(days, date) });
  }
  return { dataset: 'ERA5', reference: SEASONAL_PERIOD, windowDays: 31, resolutionKm: 25, checkedAt: new Date(nowMs).toISOString(), stages };
}
