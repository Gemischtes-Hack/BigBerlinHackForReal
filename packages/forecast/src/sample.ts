import { LAPSE_C_PER_M, LIMITS, FINDING_THRESHOLDS } from './limits.ts';
import type { RunPoint } from './limits.ts';
import type { ModelAnchor, ModelInput } from './model.ts';
import { MS_PER_HOUR } from './time.ts';
import type { Position } from './tour.ts';

const EARTH_RADIUS_M = 6_371_000;
const rad = (degrees: number): number => (degrees * Math.PI) / 180;

export function distanceM(a: Position, b: Position): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function nearestAnchor(model: ModelInput, position: Position): ModelAnchor | undefined {
  let best: ModelAnchor | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of model.anchors) {
    const d = distanceM(anchor.position, position);
    if (d < bestDistance) {
      best = anchor;
      bestDistance = d;
    }
  }
  return best;
}

/** Index of the first hour that ends at or after `atMs`, or -1 when the series does not cover it. */
export function hourEndingAtOrAfter(hoursMs: readonly number[], atMs: number): number {
  let low = 0;
  let high = hoursMs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((hoursMs[mid] ?? Number.POSITIVE_INFINITY) < atMs) low = mid + 1;
    else high = mid;
  }
  const end = hoursMs[low];
  if (end === undefined || end - atMs >= MS_PER_HOUR) return -1;
  return low;
}

/**
 * One run at one moment and height. Null when any required value is missing,
 * which the start rule treats as "this model does not reach here".
 */
export function readRun(
  model: ModelInput,
  anchor: ModelAnchor,
  runIndex: number,
  atMs: number,
  elevationM: number,
): RunPoint | null {
  return readRunAt(model, anchor, runIndex, atMs, elevationM, hourEndingAtOrAfter(model.hoursMs, atMs));
}

/** As `readRun`, with the passage hour already looked up, so a point's runs share one search. */
export function readRunAt(
  model: ModelInput,
  anchor: ModelAnchor,
  runIndex: number,
  atMs: number,
  elevationM: number,
  end: number,
): RunPoint | null {
  const run = anchor.runs[runIndex];
  if (run === undefined || end < 0) return null;
  const { hoursMs } = model;

  const endMs = hoursMs[end] as number;
  const startIndex = endMs === atMs ? end : end - 1;
  const t0 = run.temperatureC[startIndex];
  const t1 = run.temperatureC[end];
  const precipitationMm = run.precipitationMm[end];
  const gustKmh = run.gustKmh[end];
  const weatherCode = run.weatherCode[end];
  const capeJkg = run.capeJkg[end];
  if (
    t0 == null ||
    t1 == null ||
    precipitationMm == null ||
    gustKmh == null ||
    weatherCode == null ||
    capeJkg == null
  ) {
    return null;
  }

  const correction = -LAPSE_C_PER_M * (elevationM - anchor.elevationM);
  const startMs = hoursMs[startIndex] as number;
  const fraction = endMs === startMs ? 0 : (atMs - startMs) / (endMs - startMs);
  const temperatureC = t0 + (t1 - t0) * fraction + correction;

  let wetAndWarmBefore: boolean | null = null;
  if (temperatureC <= LIMITS.icingTemperatureC) {
    wetAndWarmBefore = wetAndWarm(hoursMs, run.temperatureC, run.precipitationMm, end, atMs, correction);
  }

  return {
    temperatureC,
    precipitationMm,
    gustKmh,
    weatherCode,
    capeJkg,
    wetAndWarmBefore,
    snowfall24hCm: sumBefore(hoursMs, run.snowfallCm, end, atMs, FINDING_THRESHOLDS.recentSnowHours),
    hourEndMs: endMs,
  };
}

/**
 * Whether any hour ending in the 12 h before the passage (through the passage
 * hour) had ≥ 0.2 mm/h above +0.5 °C. Null when that history is missing.
 */
function wetAndWarm(
  hoursMs: readonly number[],
  temperature: readonly (number | null)[],
  precipitation: readonly (number | null)[],
  end: number,
  atMs: number,
  correction: number,
): boolean | null {
  const earliest = atMs - LIMITS.icingHistoryH * MS_PER_HOUR;
  if ((hoursMs[0] as number) - MS_PER_HOUR > earliest) return null;
  let missing = false;
  for (let i = end; i >= 0 && (hoursMs[i] as number) > earliest; i -= 1) {
    const t = temperature[i];
    const p = precipitation[i];
    if (t == null || p == null) missing = true;
    else if (p >= LIMITS.icingWetMmPerH && t + correction > LIMITS.icingWarmC) return true;
  }
  return missing ? null : false;
}

interface Prefix {
  sum: Float64Array;
  missing: Int32Array;
}

const prefixes = new WeakMap<readonly (number | null)[], Prefix>();

/** Running sums of a series and of its missing values, built once per series. */
function prefixOf(values: readonly (number | null)[]): Prefix {
  let prefix = prefixes.get(values);
  if (prefix === undefined) {
    const sum = new Float64Array(values.length + 1);
    const missing = new Int32Array(values.length + 1);
    values.forEach((value, i) => {
      sum[i + 1] = (sum[i] as number) + (value ?? 0);
      missing[i + 1] = (missing[i] as number) + (value == null ? 1 : 0);
    });
    prefix = { sum, missing };
    prefixes.set(values, prefix);
  }
  return prefix;
}

/** Index of the first hour strictly after `t`. */
function firstAfter(hoursMs: readonly number[], t: number): number {
  let low = 0;
  let high = hoursMs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((hoursMs[mid] as number) <= t) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Sum over the hours ending in the `hours` before `atMs`, through the passage hour. Null when any is missing. */
function sumBefore(
  hoursMs: readonly number[],
  values: readonly (number | null)[],
  end: number,
  atMs: number,
  hours: number,
): number | null {
  const earliest = atMs - hours * MS_PER_HOUR;
  const low = firstAfter(hoursMs, earliest);
  if (low === 0 && (hoursMs[0] as number) - MS_PER_HOUR > earliest) return null;
  const { sum, missing } = prefixOf(values);
  if ((missing[end + 1] as number) - (missing[low] as number) > 0) return null;
  return (sum[end + 1] as number) - (sum[low] as number);
}
