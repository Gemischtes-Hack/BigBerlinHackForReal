import type { Evidence, Hazard, Instant, Tour } from '@wander/contracts';
import type { Timeline } from './timeline.ts';
import { timeAt } from './timeline.ts';

export interface LocalWeather {
  stageId: string;
  distanceM: number;
  issuedAt: Instant;
  from: Instant;
  until: Instant;
  temperatureC: number;
  windKmh: number;
  snow: boolean | null;
}

export const LOCAL_WEATHER_PROVIDER = { id: 'met-no', name: 'MET Norway · Locationforecast' };

export function localWeatherEvidence(readings: readonly LocalWeather[], tour: Tour, checkedAt: Instant): Evidence[] {
  return readings.map((reading, index) => {
    const stage = tour.stages.find((entry) => entry.id === reading.stageId)!;
    const fromM = Math.max(0, reading.distanceM - 1);
    const toM = Math.min(stage.distanceM, reading.distanceM + 1);
    return {
      id: `met-no-stage-${index + 1}`,
      kind: 'weather',
      provider: LOCAL_WEATHER_PROVIDER,
      model: null,
      product: 'deterministic',
      synthetic: tour.synthetic,
      checkedAt,
      coverage: {
        extent: tour.stages.length === 1 && fromM === 0 && toM === stage.distanceM ? 'full' : 'partial',
        intervals: [{ stageId: stage.id, fromM, toM }],
      },
      status: 'ok',
      issuedAt: reading.issuedAt,
      valid: { from: reading.from, until: reading.until },
      detail: `${stage.name} · sample at km ${(reading.distanceM / 1000).toFixed(1)}: ${Math.round(reading.temperatureC)} °C, mean wind ${Math.round(reading.windKmh)} km/h${reading.snow === true ? ', snowfall in model' : ''}.`,
    };
  });
}

/** Screen terrain and dated weather together for a closer look at steep winter passages. */
export function winterTerrain(
  terrain: readonly Hazard[], weather: readonly Hazard[], readings: readonly LocalWeather[], evidence: readonly Evidence[], tour: Tour, timeline: Timeline,
): Hazard[] {
  return terrain.map((slope) => {
    if (!slope.evidenceIds.includes('terrain-dem') || slope.category !== 'steep_trail') return slope;
    const enter = timeAt(timeline, slope.stageId, slope.fromM);
    const exit = timeAt(timeline, slope.stageId, slope.toM);
    const active = (from: Instant | null | undefined, until: Instant | null | undefined) =>
      (!from || Date.parse(from) <= exit) && (!until || Date.parse(until) > enter);
    const nearby = weather.filter((finding) =>
      finding.stageId === slope.stageId && finding.fromM < slope.toM && finding.toM > slope.fromM &&
      active(finding.window?.from, finding.window?.until));
    const snow = nearby.filter(({ category }) => category === 'recent_snow');
    const storm = nearby.filter(({ category }) => category === 'storm');
    const local = readings.findIndex((reading) => reading.stageId === slope.stageId && reading.snow === true &&
      reading.distanceM >= slope.fromM - 1500 && reading.distanceM <= slope.toM + 1500 && active(reading.from, reading.until));
    if (!tour.winter && snow.length === 0 && local < 0) return slope;
    const snowfall = snow.length > 0 || local >= 0;
    const windy = storm.length > 0 || (local >= 0 && (readings[local]?.windKmh ?? 0) >= 35);
    const supporting = [...snow, ...storm].flatMap((finding) => finding.evidenceIds);
    if (local >= 0 && evidence[local]) supporting.push(evidence[local].id);
    return {
      ...slope,
      title: snowfall ? 'Steep slope with forecast new snow' : 'Steep slope on winter route',
      detail: [slope.detail, snowfall && windy
        ? 'Snow and strong wind can form wind slabs. Check the slope, the terrain above and the runout on site.'
        : 'Snowpack, avalanche runout and local conditions must be judged on site.'].filter(Boolean).join(' '),
      evidenceIds: [...new Set([...slope.evidenceIds, ...supporting])],
    };
  });
}
