import type { Evidence, Position, Tour } from '@wander/contracts';
import type { HourlyRun, ModelAnchor, ModelInput } from '@wander/forecast';
import { fullCoverage, toInstant } from '@wander/forecast';

/**
 * Open-Meteo ensemble API. No key for non-commercial use; data CC BY 4.0
 * (attribution: Open-Meteo and the national weather services named per model).
 */
export const OPEN_METEO_ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';

export interface OpenMeteoModel {
  /** Open-Meteo `models` value. */
  id: string;
  /** Short id used in evidence ids. */
  key: string;
  name: string;
  /** Runs including the control run. A response with another count is rejected. */
  runs: number;
  service: string;
}

export const ENSEMBLE_MODELS: readonly OpenMeteoModel[] = [
  { id: 'meteoswiss_icon_ch1_ensemble', key: 'ch1', name: 'ICON-CH1-EPS', runs: 11, service: 'MeteoSwiss' },
  { id: 'meteoswiss_icon_ch2_ensemble', key: 'ch2', name: 'ICON-CH2-EPS', runs: 21, service: 'MeteoSwiss' },
  { id: 'icon_d2_eps', key: 'd2', name: 'ICON-D2-EPS', runs: 20, service: 'DWD' },
  { id: 'icon_eu_eps', key: 'eu', name: 'ICON-EU-EPS', runs: 40, service: 'DWD' },
  { id: 'ecmwf_ifs025_ensemble', key: 'ecmwf', name: 'ECMWF ENS', runs: 51, service: 'ECMWF' },
];

/** Open-Meteo variable → expected unit → HourlyRun field. */
const VARIABLES = [
  { name: 'temperature_2m', unit: '°C', field: 'temperatureC' },
  { name: 'precipitation', unit: 'mm', field: 'precipitationMm' },
  { name: 'wind_gusts_10m', unit: 'km/h', field: 'gustKmh' },
  { name: 'weather_code', unit: 'wmo code', field: 'weatherCode' },
  { name: 'cape', unit: 'J/kg', field: 'capeJkg' },
  { name: 'snowfall', unit: 'cm', field: 'snowfallCm' },
] as const satisfies readonly { name: string; unit: string; field: keyof HourlyRun }[];

export interface Anchor {
  position: Position;
  elevationM: number;
}

/** Stage waypoints, requested with their own height so Open-Meteo downscales to it. */
export function anchorsFor(tour: Tour): Anchor[] {
  const first = tour.stages[0];
  if (first === undefined) return [];
  return [first.from, ...tour.stages.map((stage) => stage.to)].map((waypoint) => ({
    position: waypoint.position,
    elevationM: waypoint.elevationM,
  }));
}

export function ensembleUrl(model: OpenMeteoModel, anchors: readonly Anchor[], dates?: { start: string; end: string }): string {
  const params = new URLSearchParams({
    latitude: anchors.map((a) => a.position[1]).join(','),
    longitude: anchors.map((a) => a.position[0]).join(','),
    elevation: anchors.map((a) => a.elevationM).join(','),
    hourly: VARIABLES.map((v) => v.name).join(','),
    models: model.id,
    ...(dates ? { start_date: dates.start, end_date: dates.end } : { past_days: '1', forecast_days: '16' }),
    timeformat: 'unixtime',
    timezone: 'GMT',
  });
  return openMeteoUrl(OPEN_METEO_ENSEMBLE_URL, params);
}

export function openMeteoUrl(endpoint: string, params: URLSearchParams): string {
  const url = new URL(endpoint);
  const key = process.env['OPEN_METEO_API_KEY'];
  if (key) {
    url.hostname = `customer-${url.hostname}`;
    params.set('apikey', key);
  }
  url.search = params.toString();
  return url.href;
}

export class ProviderError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function numberArray(value: unknown, length: number, path: string): (number | null)[] {
  if (!Array.isArray(value) || value.length !== length) throw new ProviderError(`${path}: expected ${length} values`);
  return value.map((entry, i) => {
    if (entry === null) return null;
    if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new ProviderError(`${path}[${i}]: not a number`);
    return entry;
  });
}

function parseLocation(location: unknown, model: OpenMeteoModel, anchor: Anchor, index: number) {
  if (!isRecord(location)) throw new ProviderError(`location ${index}: not an object`);
  const hourly = location['hourly'];
  const units = location['hourly_units'];
  if (!isRecord(hourly) || !isRecord(units)) throw new ProviderError(`location ${index}: hourly block missing`);
  const time = hourly['time'];
  if (!Array.isArray(time) || time.length === 0 || !time.every((t) => Number.isInteger(t))) {
    throw new ProviderError(`location ${index}: hourly.time must be unix seconds`);
  }
  const hoursMs = (time as number[]).map((t) => t * 1000);
  for (let i = 1; i < hoursMs.length; i += 1) {
    if ((hoursMs[i] as number) - (hoursMs[i - 1] as number) !== 3_600_000) {
      throw new ProviderError(`location ${index}: hourly.time is not hourly`);
    }
  }

  const runs: HourlyRun[] = Array.from({ length: model.runs }, () => ({
    temperatureC: [],
    precipitationMm: [],
    gustKmh: [],
    weatherCode: [],
    capeJkg: [],
    snowfallCm: [],
  }));
  for (const variable of VARIABLES) {
    if (units[variable.name] !== variable.unit) {
      throw new ProviderError(`location ${index}: ${variable.name} in "${String(units[variable.name])}", expected "${variable.unit}"`);
    }
    const columns = Object.keys(hourly).filter((key) => key === variable.name || key.startsWith(`${variable.name}_member`));
    if (columns.length !== model.runs) {
      throw new ProviderError(`location ${index}: ${variable.name} has ${columns.length} runs, expected ${model.runs}`);
    }
    columns.sort();
    columns.forEach((column, run) => {
      (runs[run] as HourlyRun)[variable.field] = numberArray(hourly[column], hoursMs.length, `${index}.${column}`);
    });
  }
  const anchorOut: ModelAnchor = { position: anchor.position, elevationM: anchor.elevationM, runs };
  return { hoursMs, anchor: anchorOut };
}

/** Last hour where every required variable is present for every run at every anchor. */
function lastCompleteHour(hoursMs: readonly number[], anchors: readonly ModelAnchor[]): number | null {
  for (let i = hoursMs.length - 1; i >= 0; i -= 1) {
    const complete = anchors.every((anchor) =>
      anchor.runs.every(
        (run) =>
          run.temperatureC[i] != null &&
          run.precipitationMm[i] != null &&
          run.gustKmh[i] != null &&
          run.weatherCode[i] != null &&
          run.capeJkg[i] != null,
      ),
    );
    if (complete) return hoursMs[i] as number;
  }
  return null;
}

export interface SourceIdentity {
  /** Suffix for evidence ids, e.g. "recorded". */
  idSuffix?: string;
  providerName?: string;
  detail?: string | null;
}

/**
 * Validates a multi-location ensemble response and turns it into the forecast
 * package's model input. Throws `ProviderError` on anything unexpected.
 */
export function parseEnsemble(
  body: unknown,
  model: OpenMeteoModel,
  tour: Tour,
  anchors: readonly Anchor[],
  checkedAtMs: number,
  identity: SourceIdentity = {},
): ModelInput {
  const locations = Array.isArray(body) ? body : [body];
  if (locations.length !== anchors.length) {
    throw new ProviderError(`expected ${anchors.length} locations, got ${locations.length}`);
  }
  const parsed = locations.map((location, i) => parseLocation(location, model, anchors[i] as Anchor, i));
  const hoursMs = parsed[0]?.hoursMs ?? [];
  if (!parsed.every((entry) => entry.hoursMs.length === hoursMs.length && entry.hoursMs[0] === hoursMs[0])) {
    throw new ProviderError('locations disagree on their hours');
  }
  const modelAnchors = parsed.map((entry) => entry.anchor);
  const until = lastCompleteHour(hoursMs, modelAnchors);
  const id = `ev-om-${model.key}${identity.idSuffix === undefined ? '' : `-${identity.idSuffix}`}`;
  const base = {
    id,
    kind: 'weather' as const,
    provider: { id: 'open-meteo', name: identity.providerName ?? `Open-Meteo (${model.service})` },
    model: { id: model.id, name: model.name },
    product: 'ensemble' as const,
    synthetic: false,
    checkedAt: toInstant(checkedAtMs),
  };
  const evidence: Evidence =
    until === null
      ? {
          ...base,
          coverage: { extent: 'none', intervals: [] },
          status: 'unsupported_region',
          issuedAt: null,
          valid: null,
          detail: `${model.name} liefert für diese Tour keine vollständigen Werte (Region oder Grösse fehlt).`,
        }
      : {
          ...base,
          coverage: fullCoverage(tour),
          status: 'ok',
          // Older readers require a timestamp. Keep the retrieval time and label the missing run time in detail.
          issuedAt: toInstant(checkedAtMs),
          valid: { from: toInstant(hoursMs[0] as number), until: toInstant(until) },
          detail: `${identity.detail ?? `${model.runs} Läufe. Reicht bis ${toInstant(until)}.`} Modelllaufzeit nicht angegeben. Zeitstempel ist der Abruf.`,
        };
  return { evidence, hoursMs, anchors: modelAnchors };
}

/** Evidence for a model that could not be fetched or parsed. */
export function unavailableModel(model: OpenMeteoModel, checkedAtMs: number, reason: string): ModelInput {
  return {
    evidence: {
      id: `ev-om-${model.key}`,
      kind: 'weather',
      provider: { id: 'open-meteo', name: `Open-Meteo (${model.service})` },
      model: { id: model.id, name: model.name },
      product: 'ensemble',
      synthetic: false,
      checkedAt: toInstant(checkedAtMs),
      coverage: { extent: 'none', intervals: [] },
      status: 'unavailable',
      issuedAt: null,
      valid: null,
      detail: reason,
    },
    hoursMs: [],
    anchors: [],
  };
}

export type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; headers?: Pick<Headers, 'get'>; json(): Promise<unknown> }>;

export interface FetchedModel {
  model: OpenMeteoModel;
  input: ModelInput;
  /** Raw body, for recording. Null when the request failed. */
  body: unknown;
  failed: boolean;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const FORECAST_HORIZON_HOURS = 15 * 24;
const horizonHours: Record<string, number> = { ch1: 33, ch2: 120, d2: 48, eu: 120, ecmwf: FORECAST_HORIZON_HOURS };

/** Loose outer bounds. Actual model coverage is still validated at each anchor. */
function outsideRegion(model: OpenMeteoModel, anchors: Anchor[]): boolean {
  if (model.key === 'ecmwf') return false;
  const [west, south, east, north] = model.key === 'eu' ? [-40, 20, 75, 80] : [-12, 35, 38, 65];
  return anchors.some(({ position: [lon, lat] }) => lon < west! || lon > east! || lat < south! || lat > north!);
}

interface StoredResponse { checkedAt: number; body: unknown }
class ForecastRequests {
  readonly stored = new Map<string, StoredResponse>();
  readonly active = new Map<string, Promise<StoredResponse>>();
  readonly waiting: (() => void)[] = [];
  running = 0;
  cooldownUntil = 0;

  async fetch(url: string, options: { fetch: Fetch; nowMs: number; timeoutMs?: number }, validate: (entry: StoredResponse) => void): Promise<StoredResponse> {
    const cached = this.stored.get(url);
    if (cached && options.nowMs - cached.checkedAt < 10 * MINUTE) return cached;
    const pending = this.active.get(url);
    if (pending) return pending;
    if (this.waiting.length >= 25) throw new ProviderError('Vorhersageabruf ausgelastet');

    const job = this.run(url, options, validate);
    this.active.set(url, job);
    try {
      return await job;
    } finally {
      this.active.delete(url);
    }
  }

  private async run(url: string, options: { fetch: Fetch; nowMs: number; timeoutMs?: number }, validate: (entry: StoredResponse) => void) {
    if (this.running >= 2) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.running++;
    try {
      if (options.nowMs < this.cooldownUntil) throw new ProviderError('HTTP 429, Abruf vorübergehend pausiert');
      const response = await options.fetch(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 6_000) });
      if (response.status === 429) {
        const header = response.headers?.get('retry-after');
        const seconds = header ? Number(header) : NaN;
        const until = !header ? NaN : Number.isFinite(seconds) ? options.nowMs + seconds * 1000 : Date.parse(header);
        const body = await response.json().catch(() => null);
        const daily = isRecord(body) && typeof body['reason'] === 'string' && /daily/i.test(body['reason']);
        const reset = daily ? Math.floor(options.nowMs / DAY) * DAY + DAY : options.nowMs + 5 * MINUTE;
        this.cooldownUntil = Math.max(this.cooldownUntil, options.nowMs + MINUTE, Number.isFinite(until) ? until : reset);
        throw new ProviderError(daily ? 'HTTP 429, Tageskontingent ausgeschöpft' : 'HTTP 429');
      }
      if (!response.ok) throw new ProviderError(`HTTP ${response.status}`);
      const entry = { body: await response.json(), checkedAt: options.nowMs };
      validate(entry);
      this.stored.delete(url);
      this.stored.set(url, entry);
      if (this.stored.size > 24) this.stored.delete(this.stored.keys().next().value!);
      return entry;
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}

const providers = new WeakMap<Fetch, ForecastRequests>();

export async function fetchEnsembles(
  tour: Tour,
  options: { fetch: Fetch; nowMs: number; timeoutMs?: number; departureMs?: number; arrivalMs?: number; },
): Promise<FetchedModel[]> {
  const anchors = anchorsFor(tour);
  const requests = providers.get(options.fetch) ?? new ForecastRequests();
  providers.set(options.fetch, requests);
  // Get the global model into the limited provider queue ahead of regional requests.
  const ordered = options.departureMs === undefined ? ENSEMBLE_MODELS
    : [...ENSEMBLE_MODELS.slice(-1), ...ENSEMBLE_MODELS.slice(0, -1)];
  const results = await Promise.all(ordered.map(async (model): Promise<FetchedModel> => {
    const unavailable = (reason: string, status: Evidence['status'] = 'unavailable'): FetchedModel => {
      const input = unavailableModel(model, options.nowMs, reason);
      return { model, input: { ...input, evidence: { ...input.evidence, status } } as ModelInput, body: null, failed: status === 'unavailable' };
    };
    if (options.departureMs !== undefined) {
      if (outsideRegion(model, anchors)) return unavailable('Route außerhalb der Modellregion.', 'unsupported_region');
      if (options.departureMs > options.nowMs + (horizonHours[model.key] ?? FORECAST_HORIZON_HOURS) * 3_600_000) {
        return unavailable('Abfahrt außerhalb des Prognosehorizonts.', 'not_checked');
      }
    }
    const horizonMs = (horizonHours[model.key] ?? FORECAST_HORIZON_HOURS) * 3_600_000;
    const dates = options.departureMs === undefined ? undefined : {
      start: utcDay(Math.max(options.nowMs - DAY, options.departureMs - DAY)),
      end: utcDay(Math.min((options.arrivalMs ?? options.departureMs) + 3_600_000, options.nowMs + horizonMs)),
    };
    if (dates && dates.end < dates.start) return unavailable('Tourzeit liegt vor dem verfügbaren Prognosefenster.', 'not_checked');
    const url = ensembleUrl(model, anchors, dates);
    const parse = (entry: StoredResponse) => parseEnsemble(entry.body, model, tour, anchors, entry.checkedAt);
    try {
      const entry = await requests.fetch(url, options, parse);
      return { model, input: parse(entry), body: entry.body, failed: false };
    } catch (error) {
      const reason = error instanceof ProviderError
        ? `Antwort von Open-Meteo nicht verwendbar (${error.message}).`
        : 'Open-Meteo war beim Abruf nicht erreichbar.';
      const cached = requests.stored.get(url);
      if (cached) {
        const input = parse(cached);
        const valid = input.evidence.valid;
        const expired = !valid?.until || Date.parse(valid.until) < Math.max(options.nowMs, options.departureMs ?? options.nowMs);
        if (input.evidence.status === 'ok') return {
          model,
          input: { ...input, evidence: { ...input.evidence, status: expired ? 'stale' : 'ok', detail: `Gespeicherter Abruf. ${reason}` } } as ModelInput,
          body: cached.body,
          failed: false,
        };
      }
      return unavailable(reason);
    }
  }));
  return ENSEMBLE_MODELS.map((model) => results.find((entry) => entry.model === model)!);
}
