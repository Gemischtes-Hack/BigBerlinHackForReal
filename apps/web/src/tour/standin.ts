/**
 * Synthetic stand-in for the tour-contract example (lane B, issue #1).
 *
 * Every number here is generated: the line is drawn between approximate place
 * coordinates, the elevations follow a formula and the weather is invented.
 * It is not a recorded track and not a forecast. `source.ts` swaps it for the
 * versioned contract fixture once that is published.
 */
import { haversineM, measureLine, positionAt } from './geometry.ts';
import type { Evidence, Hazard, LngLat, ProfileSample, Stage, Tour, Weather } from './model.ts';

const TIME_ZONE = 'Europe/Zurich';
const SAMPLE_SPACING_M = 100;

/** Catmull-Rom through the waypoints, with a lateral wiggle of the given amplitude. */
function drawLine(waypoints: readonly LngLat[], amplitudeDeg: number, phase: number): LngLat[] {
  const out: LngLat[] = [];
  const steps = 28;
  const n = waypoints.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = waypoints[Math.max(i - 1, 0)]!;
    const p1 = waypoints[i]!;
    const p2 = waypoints[i + 1]!;
    const p3 = waypoints[Math.min(i + 2, n - 1)]!;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const point = [0, 1].map((k) => {
        const a = p0[k]!;
        const b = p1[k]!;
        const c = p2[k]!;
        const d = p3[k]!;
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
      });
      const u = (i + t) / (n - 1);
      // Perpendicular to the overall direction, fading to zero at both ends.
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const length = Math.hypot(dx, dy) || 1;
      const wiggle = amplitudeDeg * Math.sin(u * Math.PI) * Math.sin(u * 46 + phase);
      out.push([point[0]! + (-dy / length) * wiggle, point[1]! + (dx / length) * wiggle * 0.7]);
    }
  }
  out.push(waypoints[n - 1]!);
  return out;
}

/** Tunes the wiggle so the drawn line has the stated length. */
function drawLineOfLength(waypoints: readonly LngLat[], targetM: number, phase: number): LngLat[] {
  let lo = 0;
  let hi = 0.004;
  let line = drawLine(waypoints, 0, phase);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    line = drawLine(waypoints, mid, phase);
    if (measureLine(line).totalM < targetM) lo = mid;
    else hi = mid;
  }
  return line.map(([lng, lat]) => [Number(lng.toFixed(6)), Number(lat.toFixed(6))] as const);
}

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Elevation through anchor points given as [fraction of stage, metres]. */
function elevationAt(anchors: readonly (readonly [number, number])[], fraction: number): number {
  for (let i = 0; i < anchors.length - 1; i++) {
    const [f0, e0] = anchors[i]!;
    const [f1, e1] = anchors[i + 1]!;
    if (fraction <= f1) return e0 + (e1 - e0) * smoothstep((fraction - f0) / (f1 - f0));
  }
  return anchors[anchors.length - 1]![1];
}

interface WeatherRecipe {
  /** Temperature at 1 600 m at departure. */
  baseTemperatureC: number;
  windAtValleyKmh: number;
  windAtTopKmh: number;
  freezingLevelM: number;
  /** Distance fractions between which light snowfall is written. */
  snowfall: readonly [number, number] | null;
}

function weatherAt(recipe: WeatherRecipe, elevationM: number, hoursIn: number, fraction: number, relief: number): Weather {
  const temperatureC = recipe.baseTemperatureC - ((elevationM - 1600) / 1000) * 6.5 + hoursIn * 0.7;
  const windKmh = recipe.windAtValleyKmh + (recipe.windAtTopKmh - recipe.windAtValleyKmh) * relief;
  // Wind chill after the JAG/TI formula, valid for the cold, windy cases written here.
  const v = Math.max(windKmh, 4.8) ** 0.16;
  const apparentTemperatureC = 13.12 + 0.6215 * temperatureC - 11.37 * v + 0.3965 * temperatureC * v;
  const snowing = recipe.snowfall && fraction >= recipe.snowfall[0] && fraction <= recipe.snowfall[1];
  const round1 = (x: number) => Math.round(x * 10) / 10;
  return {
    temperatureC: round1(temperatureC),
    apparentTemperatureC: round1(Math.min(temperatureC, apparentTemperatureC)),
    windKmh: Math.round(windKmh),
    gustKmh: Math.round(windKmh * 1.55 + 3),
    precipitationMmH: snowing ? round1(0.2 + 0.4 * Math.sin(((fraction - recipe.snowfall![0]) / (recipe.snowfall![1] - recipe.snowfall![0])) * Math.PI)) : 0,
    freezingLevelM: Math.round((recipe.freezingLevelM + hoursIn * 35) / 10) * 10,
  };
}

interface StageRecipe {
  id: string;
  fromName: string;
  toName: string;
  waypoints: readonly LngLat[];
  lengthM: number;
  elevation: readonly (readonly [number, number])[];
  /** Local wall-clock departure, written as the UTC instant for the tour zone in winter (UTC+1). */
  departure: string;
  weatherEvidenceId: string;
  weather: WeatherRecipe | null;
  hazards: (timeAt: (distanceM: number) => string) => Hazard[];
}

function buildStage(recipe: StageRecipe, index: number): Stage {
  const coordinates = drawLineOfLength(recipe.waypoints, recipe.lengthM, index * 1.7);
  const line = measureLine(coordinates);
  const distanceM = Math.round(line.totalM);

  const count = Math.round(distanceM / SAMPLE_SPACING_M);
  const elevations = Array.from({ length: count + 1 }, (_, i) => Math.round(elevationAt(recipe.elevation, i / count)));
  const low = Math.min(...elevations);
  const high = Math.max(...elevations);

  // Walking time per sample: 4 km/h on the flat, 300 m/h up, 500 m/h down,
  // the larger share in full and the smaller halved, plus a winter allowance.
  const WINTER = 1.2;
  let seconds = 0;
  let ascentM = 0;
  let descentM = 0;
  const startMs = Date.parse(recipe.departure);
  const profile: ProfileSample[] = [];
  for (let i = 0; i <= count; i++) {
    const at = (distanceM * i) / count;
    if (i > 0) {
      const stepM = distanceM / count;
      const rise = elevations[i]! - elevations[i - 1]!;
      if (rise > 0) ascentM += rise;
      else descentM -= rise;
      const horizontal = (stepM / 4000) * 3600;
      const vertical = rise > 0 ? (rise / 300) * 3600 : (-rise / 500) * 3600;
      seconds += (Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2) * WINTER;
    }
    const fraction = i / count;
    const relief = high > low ? (elevations[i]! - low) / (high - low) : 0;
    profile.push({
      distanceM: Math.round(at),
      elevationM: elevations[i]!,
      time: new Date(startMs + Math.round(seconds / 60) * 60_000).toISOString(),
      weather: recipe.weather ? weatherAt(recipe.weather, elevations[i]!, seconds / 3600, fraction, relief) : null,
    });
  }

  const timeAt = (at: number) => {
    const sample = profile.reduce((best, s) => (Math.abs(s.distanceM - at) < Math.abs(best.distanceM - at) ? s : best));
    return sample.time;
  };

  // Keep the geometry honest about its own length after rounding.
  const check = haversineM(positionAt(line, 0), coordinates[0]!);
  if (check > 1) throw new Error(`Stage ${recipe.id} does not start at its first vertex`);

  const last = profile[profile.length - 1]!;
  return {
    id: recipe.id,
    fromName: recipe.fromName,
    toName: recipe.toName,
    coordinates,
    distanceM,
    ascentM,
    descentM,
    durationS: (Date.parse(last.time) - startMs) / 1000,
    departure: recipe.departure,
    arrival: last.time,
    profile,
    weatherEvidenceId: recipe.weatherEvidenceId,
    hazards: recipe.hazards(timeAt),
  };
}

const ZERMATT: LngLat = [7.748, 46.0196];
const ZUM_SEE: LngLat = [7.7352, 46.0086];
const FURI: LngLat = [7.7287, 46.0022];
const HERMETJE: LngLat = [7.7204, 45.9968];
const SCHWARZSEE: LngLat = [7.7093, 45.9911];
const STAFELALP: LngLat = [7.6941, 45.9982];
const ZMUTT: LngLat = [7.7163, 46.0046];

const evidence: Evidence[] = [
  {
    id: 'weather-day-1',
    provider: 'Wander Beispieldaten',
    model: 'Beispielmodell A (synthetisch)',
    issuedAt: '2026-11-28T17:00:00.000Z',
    validFrom: '2026-11-28T18:00:00.000Z',
    validTo: '2026-11-29T18:00:00.000Z',
    status: 'checked',
    synthetic: true,
  },
  {
    id: 'weather-day-2',
    provider: 'Wander Beispieldaten',
    model: null,
    issuedAt: null,
    validFrom: null,
    validTo: null,
    status: 'unavailable',
    synthetic: true,
  },
  {
    id: 'weather-day-3',
    provider: 'Wander Beispieldaten',
    model: 'Beispielmodell B (synthetisch)',
    issuedAt: '2026-11-26T05:00:00.000Z',
    validFrom: '2026-11-26T06:00:00.000Z',
    validTo: '2026-11-29T06:00:00.000Z',
    status: 'stale',
    synthetic: true,
  },
  {
    id: 'bulletin',
    provider: 'Wander Beispieldaten',
    model: 'Beispiel-Lawinenbulletin (synthetisch)',
    issuedAt: '2026-11-28T16:00:00.000Z',
    validFrom: '2026-11-28T16:00:00.000Z',
    validTo: '2026-11-29T16:00:00.000Z',
    status: 'checked',
    synthetic: true,
  },
  {
    id: 'terrain',
    provider: 'Wander Beispieldaten',
    model: 'Beispiel-Geländemodell (synthetisch)',
    issuedAt: null,
    validFrom: null,
    validTo: null,
    status: 'checked',
    synthetic: true,
  },
];

const stages: StageRecipe[] = [
  {
    id: 'stage-1',
    fromName: 'Zermatt',
    toName: 'Schwarzsee',
    waypoints: [ZERMATT, ZUM_SEE, FURI, HERMETJE, SCHWARZSEE],
    lengthM: 6100,
    elevation: [
      [0, 1610],
      [0.3, 1790],
      [0.45, 1880],
      [0.72, 2330],
      [0.9, 2598],
      [1, 2583],
    ],
    departure: '2026-11-29T07:00:00.000Z',
    weatherEvidenceId: 'weather-day-1',
    weather: { baseTemperatureC: -2.5, windAtValleyKmh: 7, windAtTopKmh: 27, freezingLevelM: 1380, snowfall: [0.38, 0.78] },
    hazards: (timeAt) => [
      {
        id: 'stage-1-icing',
        kind: 'icing',
        severity: 'hazard',
        fromM: 0,
        toM: 3500,
        window: { from: '2026-11-29T07:00:00.000Z', to: timeAt(3500) },
        label: 'Glatteis möglich',
        note: null,
        evidenceId: 'weather-day-1',
      },
      {
        id: 'stage-1-snow-slope',
        kind: 'snow-slope',
        severity: 'hazard',
        fromM: 2600,
        toM: 4300,
        window: null,
        label: 'Schnee im Steilhang',
        note: 'Lawinenstufe 3',
        evidenceId: 'bulletin',
      },
      {
        id: 'stage-1-steep',
        kind: 'steep-terrain',
        severity: 'caution',
        fromM: 2700,
        toM: 4300,
        window: null,
        label: 'Steiles Gelände über 30°',
        note: null,
        evidenceId: 'terrain',
      },
      {
        id: 'stage-1-wind-chill',
        kind: 'wind-chill',
        severity: 'caution',
        fromM: 4300,
        toM: 6100,
        window: { from: timeAt(4300), to: null },
        label: 'Gefühlt unter −10 °C',
        note: null,
        evidenceId: 'weather-day-1',
      },
    ],
  },
  {
    id: 'stage-2',
    fromName: 'Schwarzsee',
    toName: 'Stafelalp',
    waypoints: [SCHWARZSEE, [7.7032, 45.9958], [7.6985, 45.9966], STAFELALP],
    lengthM: 3400,
    elevation: [
      [0, 2583],
      [0.15, 2560],
      [0.7, 2260],
      [1, 2199],
    ],
    departure: '2026-11-30T08:00:00.000Z',
    weatherEvidenceId: 'weather-day-2',
    weather: null,
    hazards: () => [
      {
        id: 'stage-2-steep',
        kind: 'steep-terrain',
        severity: 'caution',
        fromM: 600,
        toM: 2100,
        window: null,
        label: 'Steiles Gelände über 30°',
        note: null,
        evidenceId: 'terrain',
      },
    ],
  },
  {
    id: 'stage-3',
    fromName: 'Stafelalp',
    toName: 'Zermatt',
    waypoints: [STAFELALP, [7.7052, 46.0019], ZMUTT, [7.7318, 46.0118], ZERMATT],
    lengthM: 6800,
    elevation: [
      [0, 2199],
      [0.12, 2215],
      [0.45, 1940],
      [0.8, 1700],
      [1, 1610],
    ],
    departure: '2026-12-01T08:30:00.000Z',
    weatherEvidenceId: 'weather-day-3',
    weather: { baseTemperatureC: -1, windAtValleyKmh: 6, windAtTopKmh: 16, freezingLevelM: 1500, snowfall: null },
    hazards: (timeAt) => [
      {
        id: 'stage-3-icing',
        kind: 'icing',
        severity: 'caution',
        fromM: 1200,
        toM: 3100,
        window: { from: '2026-12-01T08:30:00.000Z', to: timeAt(3100) },
        label: 'Glatteis möglich',
        note: null,
        evidenceId: 'weather-day-3',
      },
    ],
  },
];

export function buildStandInTour(): Tour {
  return {
    schemaVersion: '0.0.0-standin',
    id: 'example-zermatt-schwarzsee',
    title: 'Zermatt → Schwarzsee',
    timeZone: TIME_ZONE,
    synthetic: true,
    stages: stages.map(buildStage),
    evidence: Object.fromEntries(evidence.map((e) => [e.id, e])),
  };
}
