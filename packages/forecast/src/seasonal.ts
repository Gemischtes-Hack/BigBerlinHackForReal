export const SEASONAL_PERIOD = { from: '1991-01-01', until: '2020-12-31' } as const;
export const FORECAST_HORIZON_DAYS = 15;
const DAY_MS = 86_400_000;

export interface HistoricalDay {
  date: string;
  lowC: number | null;
  highC: number | null;
  rainMm: number | null;
  snowCm: number | null;
}

export interface SeasonalSummary {
  typicalLowC: number;
  typicalHighC: number;
  wetDayPercent: number;
  snowfallDayPercent: number | null;
  sampleDays: number;
}

export interface SeasonalOutlook {
  dataset: 'ERA5';
  reference: typeof SEASONAL_PERIOD;
  windowDays: number;
  resolutionKm: number;
  checkedAt: string;
  stages: { id: string; date: string; elevationM: number; summary: SeasonalSummary | null }[];
}

export function seasonalSummary(days: readonly HistoricalDay[], localDate: string, radius = 15): SeasonalSummary | null {
  const dayOfYear = (date: string) => (Date.parse(`2020-${date.slice(5)}T00:00:00Z`) - Date.UTC(2020, 0, 1)) / DAY_MS;
  const center = dayOfYear(localDate);
  const seen = new Set<string>();
  const lows: number[] = [];
  const highs: number[] = [];
  let wet = 0;
  let snowDays = 0;
  let withSnow = 0;
  for (const day of days) {
    if (day.date < SEASONAL_PERIOD.from || day.date > SEASONAL_PERIOD.until || seen.has(day.date)) continue;
    seen.add(day.date);
    const difference = Math.abs(dayOfYear(day.date) - center);
    if (!Number.isFinite(difference) || Math.min(difference, 366 - difference) > radius) continue;
    if (day.lowC === null || day.highC === null || day.rainMm === null) continue;
    lows.push(day.lowC);
    highs.push(day.highC);
    if (day.rainMm >= 1) wet++;
    if (day.snowCm !== null) {
      withSnow++;
      if (day.snowCm >= 1) snowDays++;
    }
  }
  const minimum = Math.floor(30 * (2 * radius + 1) * 0.8);
  if (lows.length < minimum) return null;
  lows.sort((a, b) => a - b);
  highs.sort((a, b) => a - b);
  return {
    typicalLowC: Math.round(lows[Math.floor((lows.length - 1) * 0.2)]!),
    typicalHighC: Math.round(highs[Math.floor((highs.length - 1) * 0.8)]!),
    wetDayPercent: Math.round(wet / lows.length * 100),
    snowfallDayPercent: withSnow >= minimum ? Math.round(snowDays / withSnow * 100) : null,
    sampleDays: lows.length,
  };
}
