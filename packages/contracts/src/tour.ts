import * as z from 'zod';
import { EvidenceSchema, isEvidenceAvailable } from './evidence.ts';
import type { Evidence } from './evidence.ts';
import {
  DistanceSchema,
  IdSchema,
  InstantSchema,
  LineStringSchema,
  LocalDateSchema,
  PositionSchema,
  TimeZoneSchema,
  stageIntervalShape,
} from './primitives.ts';
import { TOUR_SCHEMA } from './version.ts';

/** Values a weather source gave for one place and time. Units are part of each name. */
export const WeatherValuesSchema = z.object({
  temperatureC: z.number(),
  windSpeedKmh: z.number().min(0),
  windGustKmh: z.number().min(0).nullable(),
  precipitationMmPerH: z.number().min(0),
  freezingLevelM: z.number().nullable(),
});
export type WeatherValues = z.infer<typeof WeatherValuesSchema>;

/**
 * Every sample names the weather source it was asked from. `values` is null
 * when that source has nothing for this place; the evidence record says why.
 */
export const SampleWeatherSchema = z.object({
  evidenceId: IdSchema,
  values: WeatherValuesSchema.nullable(),
});

export const ProfileSampleSchema = z.object({
  /** Metres from the start of the stage. */
  distanceM: DistanceSchema,
  elevationM: z.number(),
  position: PositionSchema,
  /** Predicted arrival at this point. */
  at: InstantSchema,
  weather: SampleWeatherSchema,
});
export type ProfileSample = z.infer<typeof ProfileSampleSchema>;

export const WaypointSchema = z.object({
  name: z.string().min(1),
  position: PositionSchema,
  elevationM: z.number(),
});
export type Waypoint = z.infer<typeof WaypointSchema>;

export const StageSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  from: WaypointSchema,
  to: WaypointSchema,
  geometry: LineStringSchema,
  distanceM: z.number().positive(),
  ascentM: z.number().min(0),
  descentM: z.number().min(0),
  departureAt: InstantSchema,
  arrivalAt: InstantSchema,
  /** Ordered by distance. First sample at 0, last at distanceM. */
  profile: z.array(ProfileSampleSchema).min(2),
});
export type Stage = z.infer<typeof StageSchema>;

export const HazardCategorySchema = z.enum([
  'steep_trail',
  'exposure',
  'via_ferrata',
  'glacier',
  'scree',
  'storm',
  'lightning',
  'heat',
  'cold',
  'fog',
  'darkness',
  'recent_snow',
  'rain_on_snow',
  'icing',
]);
export type HazardCategory = z.infer<typeof HazardCategorySchema>;

/** Matches the Caution and Hazard roles in docs/design.md. */
export const HazardSeveritySchema = z.enum(['caution', 'hazard']);
export type HazardSeverity = z.infer<typeof HazardSeveritySchema>;

export const HazardSchema = z.object({
  id: IdSchema,
  category: HazardCategorySchema,
  severity: HazardSeveritySchema,
  /** German, shown to the hiker. */
  title: z.string().min(1),
  detail: z.string().min(1).nullable(),
  ...stageIntervalShape,
  /**
   * When the condition exists, independent of the walker's schedule. Null for
   * permanent terrain hazards. A null bound is open on that side.
   */
  window: z.object({ from: InstantSchema.nullable(), until: InstantSchema.nullable() }).nullable(),
  evidenceIds: z.array(IdSchema).min(1),
});
export type Hazard = z.infer<typeof HazardSchema>;

/** Hazard categories that could not be judged on a stretch because evidence is missing. */
export const UnassessedSchema = z.object({
  categories: z.array(HazardCategorySchema).min(1),
  ...stageIntervalShape,
  evidenceId: IdSchema,
  /** German, shown to the hiker. */
  reason: z.string().min(1),
});
export type Unassessed = z.infer<typeof UnassessedSchema>;

export const KitItemSchema = z.object({
  id: IdSchema,
  label: z.string().min(1),
  necessity: z.enum(['required', 'recommended']),
  stageIds: z.array(IdSchema).min(1),
  /** Hazards this item answers. */
  hazardIds: z.array(IdSchema),
  note: z.string().min(1).nullable(),
});
export type KitItem = z.infer<typeof KitItemSchema>;

export const FoodCarrySchema = z.object({
  type: z.literal('carry'),
  id: IdSchema,
  label: z.string().min(1),
  amount: z.object({ value: z.number().positive(), unit: z.enum(['l', 'g', 'kcal', 'piece']) }).nullable(),
  stageIds: z.array(IdSchema).min(1),
});

export const FoodStopSchema = z.object({
  type: z.literal('stop'),
  id: IdSchema,
  kind: z.enum(['water', 'meal', 'shop']),
  label: z.string().min(1),
  stageId: IdSchema,
  distanceM: DistanceSchema,
  position: PositionSchema,
  /** "unknown" is shown as "unbekannt"; it must not be read as open. */
  availability: z.enum(['available', 'unavailable', 'unknown']),
  evidenceId: IdSchema,
});

export const FoodEntrySchema = z.discriminatedUnion('type', [FoodCarrySchema, FoodStopSchema]);
export type FoodEntry = z.infer<typeof FoodEntrySchema>;

/** What a point of interest along the route is. */
export const PoiKindSchema = z.enum([
  'hut',
  'shelter',
  'water',
  'spring',
  'peak',
  'viewpoint',
  'saddle',
  'toilet',
  'transport',
  'restaurant',
  'campsite',
  'parking',
  'shop',
  'emergency_phone',
]);
export type PoiKind = z.infer<typeof PoiKindSchema>;

/**
 * Facts the map source states about a place. Every field is optional and null
 * means the source said nothing; opening hours are never inferred.
 */
export const PoiDetailsSchema = z.object({
  /** OSM opening_hours as written, e.g. "Jun-Sep: 07:00-22:00". */
  openingHours: z.string().min(1).nullable().optional(),
  website: z.string().min(1).nullable().optional(),
  phone: z.string().min(1).nullable().optional(),
  /** True when the source marks the place as open only part of the year. */
  seasonal: z.boolean().nullable().optional(),
  /** For water and springs: whether the source calls it drinkable. Null when it does not say. */
  drinkable: z.boolean().nullable().optional(),
});
export type PoiDetails = z.infer<typeof PoiDetailsSchema>;

/**
 * A place near the route, stored with the tour so it shows without network.
 * Added in schema version 1.1.0; documents without `pois` stay valid.
 */
export const PoiSchema = z.object({
  id: IdSchema,
  kind: PoiKindSchema,
  /** Name as the source gives it, or null for unnamed places. */
  name: z.string().min(1).nullable(),
  position: PositionSchema,
  elevationM: z.number().nullable(),
  /** The stage the place lies along. */
  stageId: IdSchema,
  /** Metres along that stage to the route point nearest the place. */
  distanceM: DistanceSchema,
  /** Straight-line metres from that route point to the place. */
  offRouteM: z.number().min(0),
  /** Source of the place; must be evidence of kind "place". */
  evidenceId: IdSchema,
  /** Source object, e.g. "node/123" for OpenStreetMap. Null when the source has no id. */
  sourceRef: z.string().min(1).nullable().optional(),
  details: PoiDetailsSchema.optional(),
});
export type Poi = z.infer<typeof PoiSchema>;

export const DaylightDaySchema = z.object({
  /** Calendar date in the tour's time zone. */
  date: LocalDateSchema,
  sunriseAt: InstantSchema,
  sunsetAt: InstantSchema,
  civilDawnAt: InstantSchema.nullable(),
  civilDuskAt: InstantSchema.nullable(),
  evidenceId: IdSchema,
});
export type DaylightDay = z.infer<typeof DaylightDaySchema>;

const WeatherSnapshotSchema = z.object({
  stageId: IdSchema,
  distanceM: DistanceSchema,
  at: InstantSchema,
  evidenceId: IdSchema,
  temperatureC: z.number(),
  windKmh: z.number().nonnegative(),
  windType: z.enum(['mean', 'gust']),
  precipitationMmPerH: z.number().nonnegative().nullable(),
});
export type WeatherSnapshot = z.infer<typeof WeatherSnapshotSchema>;

const tourShape = z.object({
  schema: z.literal(TOUR_SCHEMA),
  schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  id: IdSchema,
  title: z.string().min(1),
  /** True for the invented example. Clients label it and never present it for navigation. */
  synthetic: z.boolean(),
  /** When the planner assembled this tour. */
  generatedAt: InstantSchema,
  /** Explicit winter activity in the request. */
  winter: z.boolean().optional(),
  /** IANA zone used for every time shown to the hiker. */
  timeZone: TimeZoneSchema,
  stages: z.array(StageSchema).min(1),
  /** One entry per local calendar day. Empty when daylight was not obtained. */
  daylight: z.array(DaylightDaySchema),
  hazards: z.array(HazardSchema),
  unassessed: z.array(UnassessedSchema),
  kit: z.array(KitItemSchema),
  food: z.array(FoodEntrySchema),
  /** Places along the route, ordered by stage and distance. Since 1.1.0; absent in 1.0 documents. */
  pois: z.array(PoiSchema).optional(),
  weatherSnapshots: z.array(WeatherSnapshotSchema).optional(),
  evidence: z.array(EvidenceSchema).min(1),
});

type TourShape = z.infer<typeof tourShape>;
type Path = (string | number)[];
type Report = (path: Path, message: string) => void;

const ms = (instant: string): number => Date.parse(instant);

function checkUnique(items: readonly { id: string }[], field: string, report: Report): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) report([field, index, 'id'], `Duplicate id "${item.id}"`);
    seen.add(item.id);
  });
}

function covers(evidence: Evidence, stageId: string, distanceM: number): boolean {
  return evidence.coverage.intervals.some(
    (interval) => interval.stageId === stageId && interval.fromM <= distanceM && distanceM <= interval.toM,
  );
}

function checkStage(stage: TourShape['stages'][number], path: Path, report: Report): void {
  const { profile } = stage;
  const first = profile[0];
  const last = profile[profile.length - 1];
  if (first === undefined || last === undefined) return;

  if (first.distanceM !== 0) report([...path, 'profile', 0, 'distanceM'], 'First sample must be at 0');
  if (last.distanceM !== stage.distanceM) {
    report([...path, 'profile', profile.length - 1, 'distanceM'], 'Last sample must be at the stage distanceM');
  }
  if (ms(first.at) !== ms(stage.departureAt)) {
    report([...path, 'profile', 0, 'at'], 'First sample must be at the stage departureAt');
  }
  if (ms(last.at) !== ms(stage.arrivalAt)) {
    report([...path, 'profile', profile.length - 1, 'at'], 'Last sample must be at the stage arrivalAt');
  }
  for (let i = 1; i < profile.length; i += 1) {
    const previous = profile[i - 1];
    const current = profile[i];
    if (previous === undefined || current === undefined) continue;
    if (current.distanceM <= previous.distanceM) {
      report([...path, 'profile', i, 'distanceM'], 'Samples must be ordered by increasing distance');
    }
    if (ms(current.at) < ms(previous.at)) report([...path, 'profile', i, 'at'], 'Sample times must not go backwards');
  }
}

/** Cross-references and ordering that a field-by-field schema cannot express. */
function checkIntegrity(tour: TourShape, report: Report): void {
  checkUnique(tour.stages, 'stages', report);
  checkUnique(tour.hazards, 'hazards', report);
  checkUnique(tour.kit, 'kit', report);
  checkUnique(tour.food, 'food', report);
  checkUnique(tour.evidence, 'evidence', report);
  checkUnique(tour.pois ?? [], 'pois', report);

  const stages = new Map(tour.stages.map((stage) => [stage.id, stage]));
  const evidence = new Map(tour.evidence.map((entry) => [entry.id, entry]));
  const hazardIds = new Set(tour.hazards.map((hazard) => hazard.id));

  const checkInterval = (interval: { stageId: string; fromM: number; toM: number }, path: Path): void => {
    const stage = stages.get(interval.stageId);
    if (stage === undefined) {
      report([...path, 'stageId'], `Unknown stage "${interval.stageId}"`);
      return;
    }
    if (interval.fromM >= interval.toM) report([...path, 'fromM'], 'fromM must be less than toM');
    if (interval.toM > stage.distanceM) report([...path, 'toM'], `toM exceeds the length of stage "${stage.id}"`);
  };
  const checkStageIds = (ids: readonly string[], path: Path): void => {
    ids.forEach((id, index) => {
      if (!stages.has(id)) report([...path, index], `Unknown stage "${id}"`);
    });
  };
  const checkEvidenceId = (id: string, path: Path, kind?: Evidence['kind']): Evidence | undefined => {
    const entry = evidence.get(id);
    if (entry === undefined) report(path, `Unknown evidence "${id}"`);
    else if (kind !== undefined && entry.kind !== kind) report(path, `Evidence "${id}" must be of kind "${kind}"`);
    return entry;
  };

  tour.stages.forEach((stage, stageIndex) => {
    checkStage(stage, ['stages', stageIndex], report);
    const previous = tour.stages[stageIndex - 1];
    if (previous !== undefined && ms(stage.departureAt) < ms(previous.arrivalAt)) {
      report(['stages', stageIndex, 'departureAt'], 'A stage cannot depart before the previous stage arrives');
    }
    stage.profile.forEach((sample, sampleIndex) => {
      const path: Path = ['stages', stageIndex, 'profile', sampleIndex, 'weather'];
      const source = checkEvidenceId(sample.weather.evidenceId, [...path, 'evidenceId'], 'weather');
      if (source === undefined || source.kind !== 'weather') return;
      const answered = isEvidenceAvailable(source) && covers(source, stage.id, sample.distanceM);
      if (sample.weather.values !== null && !answered) {
        report([...path, 'values'], `Evidence "${source.id}" does not cover this sample, so it cannot carry values`);
      }
      if (sample.weather.values === null && answered) {
        report([...path, 'values'], `Evidence "${source.id}" claims coverage here, so values must be present`);
      }
    });
  });

  tour.evidence.forEach((entry, index) => {
    const path: Path = ['evidence', index, 'coverage'];
    const { extent, intervals } = entry.coverage;
    intervals.forEach((interval, intervalIndex) => checkInterval(interval, [...path, 'intervals', intervalIndex]));
    const coversEveryStage = tour.stages.every((stage) =>
      intervals.some((interval) => interval.stageId === stage.id && interval.fromM === 0 && interval.toM === stage.distanceM),
    );
    if (extent === 'full' && !coversEveryStage) report([...path, 'intervals'], 'Full coverage must list every whole stage');
    if (extent === 'partial' && (intervals.length === 0 || coversEveryStage)) {
      report([...path, 'extent'], 'Partial coverage must list some but not all of the tour');
    }
    if (extent === 'none' && intervals.length > 0) report([...path, 'intervals'], 'No coverage must list no intervals');
    if (!isEvidenceAvailable(entry) && extent !== 'none') {
      report([...path, 'extent'], `Evidence with status "${entry.status}" cannot claim coverage`);
    }
    if (isEvidenceAvailable(entry) && entry.valid.until !== null && ms(entry.valid.until) <= ms(entry.valid.from)) {
      report(['evidence', index, 'valid', 'until'], 'valid.until must be after valid.from');
    }
  });

  tour.weatherSnapshots?.forEach((sample, index) => {
    const path = ['weatherSnapshots', index];
    const stage = stages.get(sample.stageId);
    if (!stage || sample.distanceM > stage.distanceM) report([...path, 'distanceM'], 'Weather sample outside its stage');
    checkEvidenceId(sample.evidenceId, [...path, 'evidenceId'], 'weather');
  });

  tour.hazards.forEach((hazard, index) => {
    checkInterval(hazard, ['hazards', index]);
    hazard.evidenceIds.forEach((id, idIndex) => checkEvidenceId(id, ['hazards', index, 'evidenceIds', idIndex]));
    const window = hazard.window;
    if (window !== null) {
      if (window.from === null && window.until === null) {
        report(['hazards', index, 'window'], 'A window needs at least one bound; use null for a permanent hazard');
      }
      if (window.from !== null && window.until !== null && ms(window.until) <= ms(window.from)) {
        report(['hazards', index, 'window', 'until'], 'window.until must be after window.from');
      }
    }
  });

  tour.unassessed.forEach((entry, index) => {
    checkInterval(entry, ['unassessed', index]);
    checkEvidenceId(entry.evidenceId, ['unassessed', index, 'evidenceId']);
  });

  tour.kit.forEach((item, index) => {
    checkStageIds(item.stageIds, ['kit', index, 'stageIds']);
    item.hazardIds.forEach((id, idIndex) => {
      if (!hazardIds.has(id)) report(['kit', index, 'hazardIds', idIndex], `Unknown hazard "${id}"`);
    });
  });

  tour.food.forEach((entry, index) => {
    if (entry.type === 'carry') {
      checkStageIds(entry.stageIds, ['food', index, 'stageIds']);
      return;
    }
    checkEvidenceId(entry.evidenceId, ['food', index, 'evidenceId']);
    const stage = stages.get(entry.stageId);
    if (stage === undefined) report(['food', index, 'stageId'], `Unknown stage "${entry.stageId}"`);
    else if (entry.distanceM > stage.distanceM) {
      report(['food', index, 'distanceM'], `distanceM exceeds the length of stage "${stage.id}"`);
    }
  });

  (tour.pois ?? []).forEach((poi, index) => {
    checkEvidenceId(poi.evidenceId, ['pois', index, 'evidenceId'], 'place');
    const stage = stages.get(poi.stageId);
    if (stage === undefined) report(['pois', index, 'stageId'], `Unknown stage "${poi.stageId}"`);
    else if (poi.distanceM > stage.distanceM) {
      report(['pois', index, 'distanceM'], `distanceM exceeds the length of stage "${stage.id}"`);
    }
  });

  const dates = new Set<string>();
  tour.daylight.forEach((day, index) => {
    if (dates.has(day.date)) report(['daylight', index, 'date'], `Duplicate date "${day.date}"`);
    dates.add(day.date);
    if (ms(day.sunsetAt) <= ms(day.sunriseAt)) report(['daylight', index, 'sunsetAt'], 'sunsetAt must be after sunriseAt');
    checkEvidenceId(day.evidenceId, ['daylight', index, 'evidenceId'], 'daylight');
  });
}

export const TourSchema = tourShape.superRefine((tour, context) => {
  checkIntegrity(tour, (path, message) => context.addIssue({ code: 'custom', path, message }));
});
export type Tour = z.infer<typeof TourSchema>;
