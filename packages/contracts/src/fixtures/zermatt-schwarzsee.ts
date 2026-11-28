import type { Evidence } from '../evidence.ts';
import { cumulativeLengthsM, pointAtLength } from '../geo.ts';
import { toInstant } from '../primitives.ts';
import type { Position, StageInterval } from '../primitives.ts';
import type { ProfileSample, Stage, Tour, WeatherValues } from '../tour.ts';
import { TOUR_SCHEMA } from '../version.ts';
import { solarDay } from './solar.ts';

/** The published example is a 1.0 document; see `buildExampleTour`. */
const EXAMPLE_SCHEMA_VERSION = '1.0.0';

/**
 * Synthetic day tour Zermatt → Schwarzsee in three stages. Place names are
 * real; the line, elevations, weather and stops are invented and are not for
 * navigation. Everything is derived from the constants in this file, so the
 * result is identical on every run.
 */

const TIME_ZONE = 'Europe/Zurich';
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

/** Saturday 10 October 2026. Zurich is on CEST, two hours ahead of UTC. */
const TOUR_DAY_UTC = Date.UTC(2026, 9, 10);
const LOCAL_UTC_OFFSET_H = 2;
const DEPARTURE = Date.UTC(2026, 9, 10, 6, 0); // 08:00 local
const GENERATED_AT = Date.UTC(2026, 9, 9, 18, 10); // 20:10 local on the evening before
const SAMPLE_SPACING_M = 100;

/** Icy stretch on stage 2. It thaws at 10:00 local, shortly after the planned passage begins. */
const ICING_FROM_M = 500;
const ICING_TO_M = 1000;
const ICING_UNTIL = Date.UTC(2026, 9, 10, 8, 0);

/** Exposed traverse on stage 3. */
const EXPOSURE_FROM_M = 1500;
const EXPOSURE_TO_M = 1900;

/** Walking time rule in the style of DIN 33466. */
const HORIZONTAL_M_PER_H = 4000;
const ASCENT_M_PER_H = 300;
const DESCENT_M_PER_H = 500;

type ControlPoint = [longitude: number, latitude: number, elevationM: number];

interface StagePlan {
  id: string;
  from: string;
  to: string;
  /** Rest before this stage starts. */
  pauseBeforeMin: number;
  line: ControlPoint[];
}

const STAGE_PLANS: StagePlan[] = [
  {
    id: 'stage-1',
    from: 'Zermatt',
    to: 'Furi',
    pauseBeforeMin: 0,
    line: [
      [7.748, 46.0242, 1608],
      [7.7476, 46.0215, 1612],
      [7.7471, 46.0188, 1620],
      [7.7462, 46.016, 1632],
      [7.7448, 46.0132, 1651],
      [7.7431, 46.0108, 1676],
      [7.741, 46.0089, 1702],
      [7.7389, 46.0073, 1741],
      [7.7366, 46.0061, 1766],
      [7.7349, 46.0047, 1758],
      [7.733, 46.0034, 1801],
      [7.7314, 46.0023, 1840],
      [7.73, 46.0015, 1867],
    ],
  },
  {
    id: 'stage-2',
    from: 'Furi',
    to: 'Hermetje',
    pauseBeforeMin: 15,
    line: [
      [7.73, 46.0015, 1867],
      [7.7281, 46.0009, 1885],
      [7.7262, 46.0012, 1906],
      [7.7243, 46.0004, 1928],
      [7.7226, 45.9995, 1949],
      [7.7209, 45.9999, 1962],
      [7.7193, 45.999, 1955],
      [7.7178, 45.9983, 1989],
      [7.7163, 45.9988, 2022],
      [7.715, 45.9985, 2053],
    ],
  },
  {
    id: 'stage-3',
    from: 'Hermetje',
    to: 'Schwarzsee',
    pauseBeforeMin: 10,
    line: [
      [7.715, 45.9985, 2053],
      [7.712, 45.9981, 2098],
      [7.709, 45.9976, 2141],
      [7.7118, 45.9968, 2185],
      [7.7146, 45.9961, 2229],
      [7.7117, 45.9954, 2274],
      [7.7088, 45.9948, 2318],
      [7.7114, 45.9941, 2362],
      [7.714, 45.9935, 2405],
      [7.7118, 45.9929, 2449],
      [7.7096, 45.9924, 2491],
      [7.711, 45.9919, 2530],
      [7.7106, 45.9914, 2560],
      [7.7095, 45.9915, 2583],
    ],
  },
];

const WEATHER_A = 'ev-weather-a';
const WEATHER_B = 'ev-weather-b';
const FIXTURE_PROVIDER = { id: 'wander-fixture', name: 'Wander Beispieldaten' };

/** Invented but internally consistent: a cold, mostly dry autumn morning that warms through the day. */
function weatherAt(elevationM: number, epochMs: number): WeatherValues {
  const localHour = ((epochMs - TOUR_DAY_UTC) / MS_PER_HOUR + LOCAL_UTC_OFFSET_H) % 24;
  const freezingLevelM = Math.round((1700 + 110 * (localHour - 4)) / 10) * 10;
  const windSpeedKmh = Math.round(6 + (elevationM - 1600) * 0.012);
  return {
    temperatureC: Math.round((freezingLevelM - elevationM) * 0.0065 * 10) / 10,
    windSpeedKmh,
    windGustKmh: Math.round(windSpeedKmh * 1.7),
    precipitationMmPerH: localHour < 8.5 ? 0.2 : 0,
    freezingLevelM,
  };
}

function interpolateElevation(line: ControlPoint[], cumulative: number[], lengthM: number): number {
  for (let i = 1; i < line.length; i += 1) {
    const start = cumulative[i - 1];
    const end = cumulative[i];
    const a = line[i - 1];
    const b = line[i];
    if (start === undefined || end === undefined || a === undefined || b === undefined) break;
    if (lengthM <= end) return a[2] + ((b[2] - a[2]) * (lengthM - start)) / (end - start);
  }
  return line[line.length - 1]?.[2] ?? 0;
}

function walkingMs(distanceM: number, climbM: number): number {
  const horizontalH = distanceM / HORIZONTAL_M_PER_H;
  const verticalH = climbM >= 0 ? climbM / ASCENT_M_PER_H : -climbM / DESCENT_M_PER_H;
  return (Math.max(horizontalH, verticalH) + Math.min(horizontalH, verticalH) / 2) * MS_PER_HOUR;
}

function buildStage(plan: StagePlan, departure: number, hasWeather: boolean): Stage {
  const coordinates: Position[] = plan.line.map(([longitude, latitude]) => [longitude, latitude]);
  const cumulative = cumulativeLengthsM(coordinates);
  const lineLength = cumulative[cumulative.length - 1] ?? 0;
  const distanceM = Math.round(lineLength);

  const distances: number[] = [];
  for (let d = 0; d < distanceM; d += SAMPLE_SPACING_M) distances.push(d);
  distances.push(distanceM);

  const profile: ProfileSample[] = [];
  let clock = departure;
  let ascentM = 0;
  let descentM = 0;
  let previous: { distanceM: number; elevationM: number } | undefined;
  for (const d of distances) {
    const lengthOnLine = (d / distanceM) * lineLength;
    const elevationM = Math.round(interpolateElevation(plan.line, cumulative, lengthOnLine));
    if (previous !== undefined) {
      const climb = elevationM - previous.elevationM;
      if (climb > 0) ascentM += climb;
      else descentM -= climb;
      clock += walkingMs(d - previous.distanceM, climb);
    }
    profile.push({
      distanceM: d,
      elevationM,
      position: pointAtLength(coordinates, cumulative, lengthOnLine),
      at: toInstant(clock),
      weather: { evidenceId: WEATHER_A, values: hasWeather ? weatherAt(elevationM, clock) : null },
    });
    previous = { distanceM: d, elevationM };
  }

  const first = plan.line[0];
  const last = plan.line[plan.line.length - 1];
  if (first === undefined || last === undefined) throw new Error(`Stage ${plan.id} has no line`);
  return {
    id: plan.id,
    name: `${plan.from} → ${plan.to}`,
    from: { name: plan.from, position: [first[0], first[1]], elevationM: first[2] },
    to: { name: plan.to, position: [last[0], last[1]], elevationM: last[2] },
    geometry: { type: 'LineString', coordinates },
    distanceM,
    ascentM,
    descentM,
    departureAt: toInstant(departure),
    arrivalAt: toInstant(clock),
    profile,
  };
}

export interface ExampleOptions {
  /**
   * The published example leaves stage 3 without weather and one source
   * unreachable. Set this to build the variant where every source answered.
   */
  complete?: boolean;
}

export function buildExampleTour(options: ExampleOptions = {}): Tour {
  const complete = options.complete === true;

  const stages: Stage[] = [];
  let clock = DEPARTURE;
  for (const plan of STAGE_PLANS) {
    const departure = clock + plan.pauseBeforeMin * MS_PER_MINUTE;
    const stage = buildStage(plan, departure, complete || plan.id !== 'stage-3');
    stages.push(stage);
    clock = Date.parse(stage.arrivalAt);
  }
  const [stage1, stage2, stage3] = stages;
  if (stage1 === undefined || stage2 === undefined || stage3 === undefined) throw new Error('Expected three stages');

  const whole = (stage: Stage): StageInterval => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM });
  const everyStage = stages.map(whole);
  const allStageIds = stages.map((stage) => stage.id);

  const checkedAt = toInstant(GENERATED_AT - 5 * MS_PER_MINUTE);
  const staticSource = {
    provider: FIXTURE_PROVIDER,
    model: null,
    product: 'map_data',
    synthetic: true,
    checkedAt,
    coverage: { extent: 'full', intervals: everyStage },
    status: 'ok',
    issuedAt: '2026-10-01T00:00:00Z',
    valid: { from: '2026-10-01T00:00:00Z', until: null },
  } as const;
  const forecastRun = {
    issuedAt: '2026-10-09T15:00:00Z',
    valid: { from: '2026-10-09T15:00:00Z', until: '2026-10-11T00:00:00Z' },
  };

  const sun = solarDay(TOUR_DAY_UTC, stage1.from.position[0], stage1.from.position[1]);

  const evidence: Evidence[] = [
    { id: 'ev-route', kind: 'route', ...staticSource, detail: 'Erfundene Linie, nicht zur Navigation geeignet.' },
    { id: 'ev-terrain', kind: 'terrain', ...staticSource, detail: 'Erfundenes Höhenprofil.' },
    {
      id: 'ev-daylight',
      kind: 'daylight',
      provider: { id: 'wander', name: 'Wander' },
      model: { id: 'noaa-solar-calculator', name: 'NOAA-Sonnenstandsformeln' },
      product: 'computed',
      synthetic: false,
      checkedAt,
      coverage: { extent: 'full', intervals: everyStage },
      status: 'ok',
      issuedAt: checkedAt,
      valid: { from: toInstant(TOUR_DAY_UTC - LOCAL_UTC_OFFSET_H * MS_PER_HOUR), until: toInstant(TOUR_DAY_UTC + 22 * MS_PER_HOUR) },
      detail: 'Berechnet für Zermatt am geometrischen Horizont, ohne Abschattung durch Berge.',
    },
    {
      id: WEATHER_A,
      kind: 'weather',
      provider: FIXTURE_PROVIDER,
      model: { id: 'example-model-a', name: 'Beispielmodell A' },
      product: 'deterministic',
      synthetic: true,
      checkedAt,
      coverage: complete
        ? { extent: 'full', intervals: everyStage }
        : { extent: 'partial', intervals: [whole(stage1), whole(stage2)] },
      status: 'ok',
      ...forecastRun,
      detail: complete ? null : 'Für den Abschnitt oberhalb von Hermetje lieferte die Quelle keine Werte.',
    },
    complete
      ? {
          id: WEATHER_B,
          kind: 'weather',
          provider: FIXTURE_PROVIDER,
          model: { id: 'example-model-b', name: 'Beispielmodell B' },
          product: 'ensemble',
          synthetic: true,
          checkedAt,
          coverage: { extent: 'full', intervals: everyStage },
          status: 'ok',
          ...forecastRun,
          detail: null,
        }
      : {
          id: WEATHER_B,
          kind: 'weather',
          provider: FIXTURE_PROVIDER,
          model: { id: 'example-model-b', name: 'Beispielmodell B' },
          product: 'ensemble',
          synthetic: true,
          checkedAt,
          coverage: { extent: 'none', intervals: [] },
          status: 'unavailable',
          issuedAt: null,
          valid: null,
          detail: 'Die Quelle war beim Abruf nicht erreichbar (Zeitüberschreitung).',
        },
    {
      id: 'ev-places',
      kind: 'place',
      ...staticSource,
      detail: 'Erfundene Einkehr- und Wasserstellen. Öffnungszeiten wurden nicht geprüft.',
    },
  ];

  return {
    schema: TOUR_SCHEMA,
    // The published example stays a 1.0 document (no places), so its bytes and
    // hashes are unchanged and it proves that 1.0 tours still read.
    schemaVersion: EXAMPLE_SCHEMA_VERSION,
    id: complete ? 'example-zermatt-schwarzsee-complete' : 'example-zermatt-schwarzsee',
    title: 'Zermatt → Schwarzsee',
    synthetic: true,
    generatedAt: toInstant(GENERATED_AT),
    timeZone: TIME_ZONE,
    stages,
    daylight: [
      {
        date: '2026-10-10',
        sunriseAt: toInstant(sun.sunrise),
        sunsetAt: toInstant(sun.sunset),
        civilDawnAt: toInstant(sun.civilDawn),
        civilDuskAt: toInstant(sun.civilDusk),
        evidenceId: 'ev-daylight',
      },
    ],
    hazards: [
      {
        id: 'hazard-icing',
        category: 'icing',
        severity: 'caution',
        title: 'Vereisung im Schatten',
        detail: 'Schattige Passage. Nach Nachtfrost bis etwa 10:00 Uhr glatt.',
        stageId: stage2.id,
        fromM: ICING_FROM_M,
        toM: ICING_TO_M,
        window: { from: null, until: toInstant(ICING_UNTIL) },
        evidenceIds: [WEATHER_A, 'ev-terrain'],
      },
      {
        id: 'hazard-exposure',
        category: 'exposure',
        severity: 'hazard',
        title: 'Ausgesetzte Passage',
        detail: 'Schmaler Pfad über steilem Gelände. Trittsicherheit erforderlich.',
        stageId: stage3.id,
        fromM: EXPOSURE_FROM_M,
        toM: EXPOSURE_TO_M,
        window: null,
        evidenceIds: ['ev-terrain', 'ev-route'],
      },
    ],
    unassessed: complete
      ? []
      : [
          {
            categories: ['storm', 'lightning', 'heat', 'cold', 'fog', 'recent_snow', 'rain_on_snow', 'icing'],
            ...whole(stage3),
            evidenceId: WEATHER_A,
            reason: 'Wetter für diesen Abschnitt nicht geprüft.',
          },
        ],
    kit: [
      {
        id: 'kit-boots',
        label: 'Feste Bergschuhe',
        necessity: 'required',
        stageIds: allStageIds,
        hazardIds: ['hazard-exposure'],
        note: null,
      },
      {
        id: 'kit-spikes',
        label: 'Grödel',
        necessity: 'recommended',
        stageIds: [stage2.id],
        hazardIds: ['hazard-icing'],
        note: 'Für die vereiste Passage am Vormittag.',
      },
      {
        id: 'kit-layers',
        label: 'Warme Schicht und Windjacke',
        necessity: 'required',
        stageIds: [stage3.id],
        hazardIds: [],
        note: complete ? null : 'Wetter für Etappe 3 nicht geprüft.',
      },
    ],
    food: [
      {
        type: 'carry',
        id: 'food-water',
        label: 'Wasser',
        amount: { value: 1.5, unit: 'l' },
        stageIds: allStageIds,
      },
      {
        type: 'carry',
        id: 'food-lunch',
        label: 'Mittagessen aus dem Rucksack',
        amount: { value: 1, unit: 'piece' },
        stageIds: [stage3.id],
      },
      {
        type: 'stop',
        id: 'food-fountain-furi',
        kind: 'water',
        label: 'Brunnen Furi (Beispiel)',
        stageId: stage1.id,
        distanceM: stage1.distanceM,
        position: stage1.to.position,
        availability: 'available',
        evidenceId: 'ev-places',
      },
      {
        type: 'stop',
        id: 'food-inn-schwarzsee',
        kind: 'meal',
        label: 'Berggasthaus Schwarzsee (Beispiel)',
        stageId: stage3.id,
        distanceM: stage3.distanceM,
        position: stage3.to.position,
        availability: 'unknown',
        evidenceId: 'ev-places',
      },
    ],
    evidence,
  };
}

/**
 * A document from a future major version, for testing how clients explain
 * what they cannot read. Its body deliberately does not match version 1.
 */
export function buildIncompatibleTour(): Record<string, unknown> {
  return {
    schema: TOUR_SCHEMA,
    schemaVersion: '2.0.0',
    id: 'example-zermatt-schwarzsee',
    title: 'Zermatt → Schwarzsee',
    zone: TIME_ZONE,
    legs: STAGE_PLANS.map((plan) => ({ ref: plan.id, label: `${plan.from} → ${plan.to}` })),
  };
}
