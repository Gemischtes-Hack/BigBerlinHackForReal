/** Start-rule limits from design.md. A run that reaches any of them at any point fails. */
export const LIMITS = {
  precipitationMmPerH: 0.5,
  gustKmh: 50,
  thunderstormCode: 95,
  capeJkg: 300,
  capePrecipitationMmPerH: 0.2,
  freezingRainCodes: [56, 57, 66, 67] as readonly number[],
  icingTemperatureC: 0,
  icingWetMmPerH: 0.2,
  icingWarmC: 0.5,
  icingHistoryH: 12,
  daylightReserveMin: 60,
  sharePercent: 80,
} as const;

/**
 * Hazard-finding thresholds. ASSUMPTION (design.md P4): proposed by lane B,
 * awaiting team review under task 1.2.
 */
export const FINDING_THRESHOLDS = {
  stormCautionGustKmh: 50,
  stormHazardGustKmh: 70,
  eventSharePercent: 20,
  heatC: 30,
  coldC: -10,
  recentSnowCm: 5,
  recentSnowHours: 24,
} as const;

/** Lapse rate for moving a temperature from the anchor to the point's height. */
export const LAPSE_C_PER_M = 0.0065;

export type Limit = 'precipitation' | 'gusts' | 'thunderstorm' | 'icing';

export const LIMIT_LABEL_EN: Record<Limit, string> = {
  precipitation: 'Precipitation from 0.5 mm/h',
  gusts: 'Gusts from 50 km/h',
  thunderstorm: 'Thunderstorm',
  icing: 'Icing',
};

/** Values of one run at one timed point, already moved to the point's height. */
export interface RunPoint {
  temperatureC: number;
  precipitationMm: number;
  gustKmh: number;
  weatherCode: number;
  capeJkg: number;
  /** ≥ 0.2 mm/h above +0.5 °C in the 12 h before. Null when that history is missing. */
  wetAndWarmBefore: boolean | null;
  /** Snowfall in the 24 h before. Null when that history is missing. */
  snowfall24hCm: number | null;
  /** End of the hour the passage falls in. */
  hourEndMs: number;
}

export function isThunderstorm(point: RunPoint): boolean {
  return (
    point.weatherCode >= LIMITS.thunderstormCode ||
    (point.capeJkg >= LIMITS.capeJkg && point.precipitationMm >= LIMITS.capePrecipitationMmPerH)
  );
}

export function isFreezingRain(point: RunPoint): boolean {
  return LIMITS.freezingRainCodes.includes(point.weatherCode);
}

/** Null when the icing history is needed but missing. */
export function isIcing(point: RunPoint): boolean | null {
  if (isFreezingRain(point)) return true;
  if (point.temperatureC > LIMITS.icingTemperatureC) return false;
  return point.wetAndWarmBefore;
}

/** First limit this run reaches at this point, or null. Undefined when icing cannot be judged. */
export function firstBreach(point: RunPoint): Limit | null | undefined {
  if (point.precipitationMm >= LIMITS.precipitationMmPerH) return 'precipitation';
  if (point.gustKmh >= LIMITS.gustKmh) return 'gusts';
  if (isThunderstorm(point)) return 'thunderstorm';
  const icing = isIcing(point);
  if (icing === null) return undefined;
  return icing ? 'icing' : null;
}

/** Whole-number share comparison: ok / total ≥ percent / 100 without floating point. */
export function meetsShare(ok: number, total: number, percent: number): boolean {
  return total > 0 && ok * 100 >= percent * total;
}
