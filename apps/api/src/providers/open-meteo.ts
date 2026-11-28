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

export function ensembleUrl(model: OpenMeteoModel, anchors: readonly Anchor[]): string {
  const params = new URLSearchParams({
    latitude: anchors.map((a) => a.position[1]).join(','),
    longitude: anchors.map((a) => a.position[0]).join(','),
    elevation: anchors.map((a) => a.elevationM).join(','),
    hourly: VARIABLES.map((v) => v.name).join(','),
    models: model.id,
    past_days: '1',
    forecast_days: '16',
    timeformat: 'unixtime',
    timezone: 'GMT',
  });
  return `${OPEN_METEO_ENSEMBLE_URL}?${params.toString()}`;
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
          // Open-Meteo does not state the run time; the first hour is the earliest it could be.
          issuedAt: toInstant(hoursMs[0] as number),
          valid: { from: toInstant(hoursMs[0] as number), until: toInstant(until) },
          detail: identity.detail ?? `${model.runs} Läufe. Reicht bis ${toInstant(until)}.`,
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

export type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface FetchedModel {
  model: OpenMeteoModel;
  input: ModelInput;
  /** Raw body, for recording. Null when the request failed. */
  body: unknown;
  failed: boolean;
}

export async function fetchEnsembles(
  tour: Tour,
  options: { fetch: Fetch; nowMs: number; timeoutMs?: number },
): Promise<FetchedModel[]> {
  const anchors = anchorsFor(tour);
  return Promise.all(
    ENSEMBLE_MODELS.map(async (model): Promise<FetchedModel> => {
      try {
        const response = await options.fetch(ensembleUrl(model, anchors), {
          signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
        });
        if (!response.ok) throw new ProviderError(`HTTP ${response.status}`);
        const body = await response.json();
        return { model, input: parseEnsemble(body, model, tour, anchors, options.nowMs), body, failed: false };
      } catch (error) {
        const reason =
          error instanceof ProviderError
            ? `Antwort von Open-Meteo nicht verwendbar (${error.message}).`
            : 'Open-Meteo war beim Abruf nicht erreichbar.';
        return { model, input: unavailableModel(model, options.nowMs, reason), body: null, failed: true };
      }
    }),
  );
}
