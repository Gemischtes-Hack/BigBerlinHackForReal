import type { Evidence, Tour } from '@wander/contracts';
import type { HourlyRun, ModelAnchor, ModelInput } from '@wander/forecast';
import { fullCoverage, toInstant } from '@wander/forecast';
import { z } from 'zod';
import { ProviderError, anchorsFor, type Anchor, type Fetch, type SourceIdentity } from './open-meteo.ts';

/**
 * Google Maps Platform Weather API, hourly forecast. One deterministic
 * forecast per place, up to 240 hours, 24 hours per page. Needs a key with
 * billing (GOOGLE_WEATHER_API_KEY, read by apps/api only).
 */
export const GOOGLE_WEATHER_HOURLY_URL = 'https://weather.googleapis.com/v1/forecast/hours:lookup';
export const GOOGLE_WEATHER_MAX_HOURS = 240;
const PAGE_HOURS = 24;
const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 86_400_000;
const CACHE_MS = 30 * MINUTE;
const MAX_ANCHORS = 12;

export const GOOGLE_PROVIDER = { id: 'google-weather', name: 'Google Maps Platform · Weather API' } as const;
export const GOOGLE_MODEL = { id: 'google-weather-hourly', name: 'Google Weather' } as const;

const quantity = (unit: string) => z.object({ quantity: z.number().optional(), unit: z.literal(unit) });
const speed = z.object({ value: z.number().optional(), unit: z.literal('KILOMETERS_PER_HOUR') });
const hourSchema = z.object({
  interval: z.object({ startTime: z.string().datetime({ offset: true }), endTime: z.string().datetime({ offset: true }) }),
  weatherCondition: z.object({ type: z.string().optional() }).optional(),
  temperature: z.object({ degrees: z.number(), unit: z.literal('CELSIUS') }),
  precipitation: z.object({
    probability: z.object({ percent: z.number().optional(), type: z.string().optional() }).optional(),
    qpf: quantity('MILLIMETERS').optional(),
    snowQpf: quantity('MILLIMETERS').optional(),
  }).optional(),
  wind: z.object({ speed: speed.optional(), gust: speed.optional() }).optional(),
  thunderstormProbability: z.number().optional(),
});
const pageSchema = z.object({
  forecastHours: z.array(hourSchema).default([]),
  nextPageToken: z.string().optional(),
});
export type GoogleHour = z.infer<typeof hourSchema>;

/**
 * Google condition types → WMO codes, only as far as the start rule reads
 * them: thunderstorms (≥ 95) and freezing precipitation. Everything else
 * becomes a coarse code that triggers nothing on its own.
 */
export function wmoCode(hour: GoogleHour): number {
  const type = hour.weatherCondition?.type ?? '';
  if (/HAIL/.test(type) && /THUNDER/.test(type)) return 96;
  if (/THUNDER/.test(type) || (hour.thunderstormProbability ?? 0) >= 50) return 95;
  if (/FREEZING/.test(type)) return 66;
  if (/SNOW/.test(type)) return 71;
  if (/RAIN|SHOWER|HAIL/.test(type)) return 61;
  if (/CLOUDY/.test(type)) return 3;
  return 0;
}

/**
 * One anchor's pages as a single run. The value at hour end i is read from the
 * hour that starts there, since Google gives temperature per hour, while
 * precipitation and gusts belong to the hour that ends at i.
 */
function anchorRun(hours: readonly GoogleHour[], hoursMs: readonly number[]): HourlyRun {
  const byEnd = new Map(hours.map((hour) => [Date.parse(hour.interval.endTime), hour]));
  const byStart = new Map(hours.map((hour) => [Date.parse(hour.interval.startTime), hour]));
  const run: HourlyRun = { temperatureC: [], precipitationMm: [], gustKmh: [], weatherCode: [], capeJkg: [], snowfallCm: [] };
  for (const endMs of hoursMs) {
    const hour = byEnd.get(endMs);
    const next = byStart.get(endMs) ?? hour;
    run.temperatureC.push(next?.temperature.degrees ?? null);
    run.precipitationMm.push(hour ? hour.precipitation?.qpf?.quantity ?? null : null);
    run.gustKmh.push(hour ? hour.wind?.gust?.value ?? hour.wind?.speed?.value ?? null : null);
    run.weatherCode.push(hour ? wmoCode(hour) : null);
    // Google gives no CAPE. Thunderstorms come from the condition and its probability instead.
    run.capeJkg.push(hour ? 0 : null);
    // Snow as water equivalent in mm; the usual 1:10 rule makes that roughly as many cm of fresh snow.
    const snow = hour?.precipitation?.snowQpf?.quantity;
    run.snowfallCm.push(snow === undefined ? null : snow);
  }
  return run;
}

/**
 * Validates the pages for every anchor and builds one deterministic model.
 * Throws `ProviderError` on anything unexpected.
 */
export function parseGoogleWeather(
  pagesPerAnchor: readonly unknown[][],
  tour: Tour,
  anchors: readonly Anchor[],
  checkedAtMs: number,
  identity: SourceIdentity = {},
): ModelInput {
  if (pagesPerAnchor.length !== anchors.length) throw new ProviderError(`expected ${anchors.length} places, got ${pagesPerAnchor.length}`);
  const hoursPerAnchor = pagesPerAnchor.map((pages, index) => pages.flatMap((page, p) => {
    const parsed = pageSchema.safeParse(page);
    if (!parsed.success) throw new ProviderError(`place ${index} page ${p}: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    return parsed.data.forecastHours;
  }));
  for (const [index, hours] of hoursPerAnchor.entries()) {
    for (const hour of hours) {
      if (Date.parse(hour.interval.endTime) - Date.parse(hour.interval.startTime) !== HOUR) throw new ProviderError(`place ${index}: interval is not one hour`);
    }
  }
  // Hours every anchor has, so the shared series has no holes at a single place.
  const ends = hoursPerAnchor.map((hours) => new Set(hours.map((hour) => Date.parse(hour.interval.endTime))));
  const hoursMs = [...(ends[0] ?? [])].filter((ms) => ends.every((set) => set.has(ms))).sort((a, b) => a - b);
  const modelAnchors: ModelAnchor[] = anchors.map((anchor, index) => ({
    position: anchor.position,
    elevationM: anchor.elevationM,
    runs: [anchorRun(hoursPerAnchor[index] ?? [], hoursMs)],
  }));
  const id = `ev-google-weather${identity.idSuffix === undefined ? '' : `-${identity.idSuffix}`}`;
  const base = {
    id,
    kind: 'weather' as const,
    provider: { id: GOOGLE_PROVIDER.id, name: identity.providerName ?? GOOGLE_PROVIDER.name },
    model: { ...GOOGLE_MODEL },
    product: 'deterministic' as const,
    synthetic: false,
    checkedAt: toInstant(checkedAtMs),
  };
  const first = hoursMs[0];
  const last = hoursMs[hoursMs.length - 1];
  if (first === undefined || last === undefined) {
    return {
      evidence: { ...base, coverage: { extent: 'none', intervals: [] }, status: 'unsupported_region', issuedAt: null, valid: null,
        detail: 'Google Weather liefert für diese Tour keine Stundenwerte.' },
      hoursMs: [],
      anchors: [],
    };
  }
  const evidence: Evidence = {
    ...base,
    coverage: fullCoverage(tour),
    status: 'ok',
    issuedAt: toInstant(checkedAtMs),
    valid: { from: toInstant(first - HOUR), until: toInstant(last) },
    detail: `${identity.detail ?? `Einzellauf an ${anchors.length} Wegpunkten, reicht bis ${toInstant(last)}.`} Kein CAPE: Gewitter aus Wetterlage und Gewitterwahrscheinlichkeit. Höhenbezug nicht angegeben, als Wegpunkthöhe angenommen. Modelllaufzeit nicht angegeben, Zeitstempel ist der Abruf.`,
  };
  return { evidence, hoursMs, anchors: modelAnchors };
}

export function unavailableGoogle(checkedAtMs: number, reason: string, status: Exclude<Evidence['status'], 'ok' | 'stale'> = 'unavailable'): ModelInput {
  return {
    evidence: {
      id: 'ev-google-weather',
      kind: 'weather',
      provider: { ...GOOGLE_PROVIDER },
      model: { ...GOOGLE_MODEL },
      product: 'deterministic',
      synthetic: false,
      checkedAt: toInstant(checkedAtMs),
      coverage: { extent: 'none', intervals: [] },
      status,
      issuedAt: null,
      valid: null,
      detail: reason,
    },
    hoursMs: [],
    anchors: [],
  };
}

/** At most `MAX_ANCHORS` stage waypoints, spread over the tour and always with both ends. */
export function googleAnchors(tour: Tour): Anchor[] {
  const all = anchorsFor(tour);
  if (all.length <= MAX_ANCHORS) return all;
  return Array.from({ length: MAX_ANCHORS }, (_, i) => all[Math.round((i * (all.length - 1)) / (MAX_ANCHORS - 1))] as Anchor);
}

export function hourlyUrl(anchor: Anchor, hours: number, pageToken?: string): string {
  const params = new URLSearchParams({
    'location.latitude': anchor.position[1].toFixed(5),
    'location.longitude': anchor.position[0].toFixed(5),
    hours: String(hours),
    pageSize: String(PAGE_HOURS),
    unitsSystem: 'METRIC',
    languageCode: 'de',
  });
  if (pageToken) params.set('pageToken', pageToken);
  return `${GOOGLE_WEATHER_HOURLY_URL}?${params}`;
}

export interface GoogleWeatherOptions {
  apiKey: () => string | undefined;
  /** Billable requests (pages) per UTC day. Further requests are not made. */
  dailyLimit?: number;
}

export interface GoogleFetched {
  input: ModelInput;
  /** Raw pages per anchor, for recording. Null when nothing was fetched. */
  pages: unknown[][] | null;
}

interface Stored { checkedAt: number; pages: unknown[] }

/**
 * Cached (30 min per place and horizon), rate-limited (two requests at a time,
 * a daily page budget, a pause after 429) client. Returns null when no key is
 * configured, so the model only appears where Google is set up.
 */
export function googleWeather(fetch: Fetch, options: GoogleWeatherOptions) {
  const stored = new Map<string, Stored>();
  const active = new Map<string, Promise<Stored>>();
  const waiting: (() => void)[] = [];
  const dailyLimit = options.dailyLimit ?? 400;
  let running = 0;
  let cooldownUntil = 0;
  let budget = { day: 0, used: 0 };

  async function slot<T>(work: () => Promise<T>): Promise<T> {
    if (running >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  }

  async function page(url: string, key: string, nowMs: number): Promise<{ body: unknown; next: string | undefined }> {
    return slot(async () => {
      if (nowMs < cooldownUntil) throw new ProviderError('HTTP 429, Abruf vorübergehend pausiert');
      const day = Math.floor(nowMs / DAY);
      if (budget.day !== day) budget = { day, used: 0 };
      if (budget.used >= dailyLimit) throw new ProviderError('Tagesbudget für Google-Abrufe aufgebraucht');
      budget.used++;
      const response = await fetch(url, { signal: AbortSignal.timeout(6_000), headers: { 'X-Goog-Api-Key': key } });
      if (response.status === 429) {
        cooldownUntil = Math.max(cooldownUntil, nowMs + 5 * MINUTE);
        throw new ProviderError('HTTP 429');
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { status?: string; message?: string } } | null;
        throw new ProviderError(`HTTP ${response.status}${body?.error?.status ? ` ${body.error.status}` : ''}`);
      }
      const body = await response.json();
      const parsed = pageSchema.safeParse(body);
      if (!parsed.success) throw new ProviderError('Antwort entspricht nicht dem erwarteten Format');
      return { body, next: parsed.data.nextPageToken };
    });
  }

  async function anchorPages(anchor: Anchor, hours: number, key: string, nowMs: number): Promise<Stored> {
    const cacheKey = `${anchor.position[1].toFixed(3)},${anchor.position[0].toFixed(3)}:${hours}`;
    const cached = stored.get(cacheKey);
    if (cached && nowMs - cached.checkedAt < CACHE_MS) return cached;
    const pending = active.get(cacheKey);
    if (pending) return pending;
    const job = (async () => {
      const pages: unknown[] = [];
      let token: string | undefined;
      do {
        const { body, next } = await page(hourlyUrl(anchor, hours, token), key, nowMs);
        pages.push(body);
        token = next;
      } while (token && pages.length < Math.ceil(GOOGLE_WEATHER_MAX_HOURS / PAGE_HOURS));
      const entry = { checkedAt: nowMs, pages };
      stored.delete(cacheKey);
      stored.set(cacheKey, entry);
      if (stored.size > 64) stored.delete(stored.keys().next().value!);
      return entry;
    })();
    active.set(cacheKey, job);
    try {
      return await job;
    } finally {
      active.delete(cacheKey);
    }
  }

  return async (tour: Tour, at: { nowMs: number; departureMs?: number; arrivalMs?: number }): Promise<GoogleFetched | null> => {
    const key = options.apiKey();
    if (!key) return null;
    const { nowMs } = at;
    const horizonEnd = nowMs + GOOGLE_WEATHER_MAX_HOURS * HOUR;
    if (at.departureMs !== undefined && at.departureMs > horizonEnd) {
      return { input: unavailableGoogle(nowMs, 'Abfahrt außerhalb des Prognosehorizonts (240 Stunden).', 'not_checked'), pages: null };
    }
    // Only the hours up to arrival, in whole pages so nearby requests share the cache.
    const untilMs = at.arrivalMs ?? at.departureMs ?? nowMs + 3 * DAY;
    const wanted = Math.ceil((Math.min(untilMs, horizonEnd) - nowMs) / HOUR) + 2;
    const hours = Math.min(GOOGLE_WEATHER_MAX_HOURS, Math.max(PAGE_HOURS, Math.ceil(wanted / PAGE_HOURS) * PAGE_HOURS));
    const anchors = googleAnchors(tour);
    try {
      const entries = await Promise.all(anchors.map((anchor) => anchorPages(anchor, hours, key, nowMs)));
      const pages = entries.map((entry) => entry.pages);
      const checkedAt = Math.min(...entries.map((entry) => entry.checkedAt));
      return { input: parseGoogleWeather(pages, tour, anchors, checkedAt), pages };
    } catch (error) {
      const reason = error instanceof ProviderError
        ? `Antwort von Google Weather nicht verwendbar (${error.message}).`
        : 'Google Weather war beim Abruf nicht erreichbar.';
      return { input: unavailableGoogle(nowMs, reason), pages: null };
    }
  };
}

export type GoogleWeather = ReturnType<typeof googleWeather>;
