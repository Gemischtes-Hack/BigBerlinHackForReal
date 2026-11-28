/**
 * PROVISIONAL example tour, Zermatt → Schwarzsee in three stages.
 *
 * Stand-in for the shared fixture of tour-contract (lane B, issue #1), to be
 * deleted once that fixture merges. The line is interpolated between place
 * coordinates and is not a surveyed trail; heights come from the synthetic
 * terrain; weather, bulletin and daylight values are invented and labelled so.
 * It carries the cases the offline path must preserve: a distinct model name,
 * one unavailable source and a timed hazard.
 */
import { TOUR_SCHEMA } from '../../src/offline/provisional-tour.ts';
import type { Evidence, ProfileSample, ProvisionalTour, Stage } from '../../src/offline/provisional-tour.ts';
import { elevationAt } from './terrain.ts';

interface Place {
  name: string;
  lon: number;
  lat: number;
}

const ZERMATT: Place = { name: 'Zermatt', lon: 7.7491, lat: 46.0207 };
const ZUM_SEE: Place = { name: 'Zum See', lon: 7.739, lat: 46.0075 };
const FURI: Place = { name: 'Furi', lon: 7.733, lat: 46.003 };
const HERMETTJI: Place = { name: 'Hermettji', lon: 7.7215, lat: 45.9975 };
const SCHWARZSEE: Place = { name: 'Schwarzsee', lon: 7.7107, lat: 45.9917 };

const LEGS: Place[][] = [
  [ZERMATT, ZUM_SEE, FURI],
  [FURI, HERMETTJI],
  [HERMETTJI, SCHWARZSEE],
];

const HOUR = 3_600_000;
const PROVIDER = 'Synthetisches Beispiel';
const MODEL = 'ICON-CH1 (synthetisch)';

function haversineM(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}

/** A gently winding line through the places, 24 points per segment. */
function trace(places: Place[]): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (let i = 0; i < places.length - 1; i += 1) {
    const from = places[i]!;
    const to = places[i + 1]!;
    const dLon = to.lon - from.lon;
    const dLat = to.lat - from.lat;
    const length = Math.hypot(dLon, dLat);
    for (let step = i === 0 ? 0 : 1; step <= 24; step += 1) {
      const t = step / 24;
      // Sideways sway of up to roughly 70 m, zero at both places.
      const sway = 0.0008 * Math.sin(Math.PI * t) * Math.sin(3 * Math.PI * t + i);
      points.push([
        Number((from.lon + dLon * t - (dLat / length) * sway).toFixed(6)),
        Number((from.lat + dLat * t + (dLon / length) * sway).toFixed(6)),
      ]);
    }
  }
  return points;
}

function instant(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

export interface ExampleOptions {
  id?: string;
  title?: string;
  /** Hours by which the forecast run is later than the base example. Yields a second pack version. */
  refreshHours?: number;
}

export function buildExampleTour(options: ExampleOptions = {}): ProvisionalTour {
  const refresh = (options.refreshHours ?? 0) * HOUR;
  const departure = Date.parse('2026-10-17T05:30:00Z');
  const issuedAt = Date.parse('2026-10-16T15:00:00Z') + refresh;
  const retrievedAt = issuedAt + 40 * 60_000;

  let clock = departure;
  const stages: Stage[] = LEGS.map((places, index) => {
    const coordinates = trace(places);
    const profile: ProfileSample[] = [];
    let distance = 0;
    let ascent = 0;
    let descent = 0;
    coordinates.forEach((point, i) => {
      if (i > 0) distance += haversineM(coordinates[i - 1]!, point);
      const elevation = Math.round(elevationAt(point[0], point[1]));
      const previous = profile.at(-1);
      if (previous) {
        if (elevation > previous.elevationM) ascent += elevation - previous.elevationM;
        else descent += previous.elevationM - elevation;
      }
      profile.push({ distanceM: Math.round(distance), elevationM: elevation });
    });
    // Walking time after DIN 33466: 4 km/h, 300 m/h up, 500 m/h down; the larger share plus half the smaller.
    const horizontalH = distance / 4000;
    const verticalH = ascent / 300 + descent / 500;
    const durationMs = Math.round(((Math.max(horizontalH, verticalH) + Math.min(horizontalH, verticalH) / 2) * HOUR) / 60_000) * 60_000;
    const startsAt = clock;
    clock += durationMs;
    return {
      id: `stage-${index + 1}`,
      name: `${places[0]!.name} → ${places.at(-1)!.name}`,
      geometry: { type: 'LineString', coordinates },
      distanceM: Math.round(distance),
      ascentM: ascent,
      descentM: descent,
      startsAt: instant(startsAt),
      endsAt: instant(clock),
      profile,
      hazards: [],
    };
  });

  // A timed hazard on the last stage: the stretch the hiker crosses while it is still frozen.
  const last = stages[2]!;
  const fromM = Math.round(last.distanceM * 0.35);
  const toM = Math.round(last.distanceM * 0.7);
  const lastStart = Date.parse(last.startsAt);
  const lastDuration = Date.parse(last.endsAt) - lastStart;
  last.hazards.push({
    id: 'hazard-icing-1',
    kind: 'icing',
    label: 'Vereiste Wegpassage',
    severity: 'caution',
    fromM,
    toM,
    from: instant(lastStart + Math.round((lastDuration * 0.35) / 60_000) * 60_000),
    to: instant(lastStart + Math.round((lastDuration * 0.7) / 60_000) * 60_000),
    evidenceId: 'weather-stage-3',
  });

  const forecastWindow = (stage: Stage) => ({
    validFrom: instant(Math.floor(Date.parse(stage.startsAt) / HOUR) * HOUR),
    validTo: instant(Math.ceil(Date.parse(stage.endsAt) / HOUR) * HOUR),
  });
  const warmer = options.refreshHours ? 1 : 0;
  const evidence: Evidence[] = [
    {
      id: 'weather-stage-1',
      kind: 'weather',
      stageId: 'stage-1',
      provider: PROVIDER,
      model: MODEL,
      status: 'ok',
      issuedAt: instant(issuedAt),
      retrievedAt: instant(retrievedAt),
      ...forecastWindow(stages[0]!),
      summary: 'Klar, schwacher Talwind',
      values: { temperatureC: 3 + warmer, windKmh: 8, gustKmh: 15, precipitationMm: 0, freezingLevelM: 2350 },
    },
    {
      // The provider did not answer for this stage. The gap is kept, not filled.
      id: 'weather-stage-2',
      kind: 'weather',
      stageId: 'stage-2',
      provider: PROVIDER,
      model: MODEL,
      status: 'unavailable',
      retrievedAt: instant(retrievedAt),
    },
    {
      id: 'weather-stage-3',
      kind: 'weather',
      stageId: 'stage-3',
      provider: PROVIDER,
      model: MODEL,
      status: 'ok',
      issuedAt: instant(issuedAt),
      retrievedAt: instant(retrievedAt),
      ...forecastWindow(last),
      summary: 'Sonnig, Schattenhänge gefroren',
      values: { temperatureC: -2 + warmer, windKmh: 22, gustKmh: 38, precipitationMm: 0, freezingLevelM: 2350 },
    },
    {
      id: 'bulletin-1',
      kind: 'avalanche-bulletin',
      provider: `${PROVIDER} (kein amtliches Bulletin)`,
      status: 'ok',
      issuedAt: instant(issuedAt),
      retrievedAt: instant(retrievedAt),
      validFrom: instant(issuedAt),
      validTo: instant(issuedAt + 24 * HOUR),
      summary: 'Stufe 2 (mäßig) oberhalb 2400 m in Schattenhängen. Erfundener Beispieltext.',
      values: { dangerLevel: 2 },
    },
    {
      id: 'daylight-1',
      kind: 'daylight',
      provider: PROVIDER,
      status: 'ok',
      retrievedAt: instant(retrievedAt),
      validFrom: '2026-10-17T00:00:00Z',
      validTo: '2026-10-17T22:00:00Z',
      values: { sunrise: '2026-10-17T05:52:00Z', sunset: '2026-10-17T16:39:00Z' },
    },
  ];

  return {
    schema: TOUR_SCHEMA,
    id: options.id ?? 'zermatt-schwarzsee',
    title: options.title ?? 'Zermatt → Schwarzsee',
    synthetic: true,
    notice: 'Synthetisches Beispiel. Linie, Gelände, Wetter und Bulletin sind erfunden. Nicht zur Navigation verwenden.',
    timeZone: 'Europe/Zurich',
    departure: instant(departure),
    stages,
    evidence,
  };
}
