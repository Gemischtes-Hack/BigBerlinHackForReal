import * as z from 'zod';
import { DistanceSchema, IdSchema, InstantSchema, LineStringSchema, PositionSchema, WaypointSchema } from '@wander/contracts';
import type { Tour } from '@wander/contracts';

// Proposed for tour contract 1.1 (see openspec/changes/field-companion/design.md):
// places along the route that are not food stops, and measured ways off it.
// Read from the stored document when present; absent or malformed means "nicht gespeichert".
// Remove once the contract carries them.

const ClockSchema = z.string().regex(/^\d{2}:\d{2}$/);

/** Departures of one day at a stop, as checked when planning. */
export const DeparturesDaySchema = z.object({
  count: z.number().int().min(0),
  first: ClockSchema.nullable(),
  last: ClockSchema.nullable(),
  directions: z.array(
    z.object({
      to: z.string().min(1),
      count: z.number().int().min(0),
      first: ClockSchema.nullable(),
      last: ClockSchema.nullable(),
      typicalIntervalMin: z.number().positive().nullable(),
    }),
  ),
});
export type DeparturesDay = z.infer<typeof DeparturesDaySchema>;

/** A fact shown to the hiker, in both languages or one text for both. */
const LocalTextSchema = z.union([z.string().min(1), z.object({ de: z.string().min(1), en: z.string().min(1) })]);
export type LocalText = z.infer<typeof LocalTextSchema>;

/** Hut facts for the staffed season, summarised from the hut's own pages (proposed for 1.1). */
export const HutFactsSchema = z.object({
  season: LocalTextSchema.nullable().optional(),
  dinner: LocalTextSchema.nullable().optional(),
  breakfast: LocalTextSchema.nullable().optional(),
  payment: LocalTextSchema.nullable().optional(),
  reception: LocalTextSchema.nullable().optional(),
  dogs: LocalTextSchema.nullable().optional(),
  phone: z.string().min(1).nullable().optional(),
  bookingUrl: z.string().min(1).nullable().optional(),
  source: z.string().min(1).nullable().optional(),
});
export type HutFacts = z.infer<typeof HutFactsSchema>;

export const PlaceSchema = z.object({
  id: IdSchema,
  /** water and restaurant add to the tour's own food stops, for example springs and inns from OSM. */
  kind: z.enum(['hut', 'shelter', 'transit_stop', 'toilet', 'water', 'restaurant', 'pass']),
  /** German, shown to the hiker. */
  label: z.string().min(1),
  /** Where the route passes closest, like hazards and food stops. */
  stageId: IdSchema,
  distanceM: DistanceSchema,
  /** Straight line from that route point to the place. */
  offRouteM: z.number().min(0),
  position: PositionSchema,
  /** "unknown" is shown as "unbekannt"; it must not be read as open. */
  availability: z.enum(['available', 'unavailable', 'unknown']),
  detail: z.string().min(1).nullable(),
  evidenceId: IdSchema,
  /** Huts only: the unstaffed room kept open outside the season. */
  winterRoom: z
    .object({
      status: z.enum(['available', 'unavailable', 'unknown']),
      places: z.number().int().positive().nullable(),
      /** False when only secondary sources mention it. */
      confirmed: z.boolean(),
    })
    .optional(),
  /** Huts only: what the hut itself says about its season, food, payment, reception and dogs. */
  facts: HutFactsSchema.optional(),
  /** Passes only: the height of the saddle. */
  elevationM: z.number().nullable().optional(),
  /** Stops only: departures per local date, from the timetable checked when planning. */
  timetable: z.object({ days: z.record(z.iso.date(), DeparturesDaySchema) }).optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

export const ExitSchema = z.object({
  id: IdSchema,
  /** German, for example "Abstieg nach Zmutt". */
  label: z.string().min(1),
  /** Junction on the route. */
  stageId: IdSchema,
  distanceM: DistanceSchema,
  to: WaypointSchema,
  geometry: LineStringSchema,
  lengthM: z.number().positive(),
  ascentM: z.number().min(0),
  descentM: z.number().min(0),
  /** Walking time from the junction at the tour's planned pace. */
  durationMin: z.number().positive(),
  evidenceId: IdSchema,
});
export type Exit = z.infer<typeof ExitSchema>;

/** A stretch without mobile coverage on the coverage map used when planning. */
export const CoverageGapSchema = z.object({
  stageId: IdSchema,
  fromM: DistanceSchema,
  toM: DistanceSchema,
  evidenceId: IdSchema,
});
export type CoverageGap = z.infer<typeof CoverageGapSchema>;

/** Mobile coverage along the route on the coverage map (4G): all networks, fewer than three, none. */
export const CoverageRunSchema = z.object({
  stageId: IdSchema,
  fromM: DistanceSchema,
  toM: DistanceSchema,
  value: z.enum(['all3', 'lt3', 'none']),
  evidenceId: IdSchema,
});
export type CoverageRun = z.infer<typeof CoverageRunSchema>;

/** A named peak, lake or glacier near the route, for "which mountain is that". */
export const LandmarkSchema = z.object({
  id: IdSchema,
  kind: z.enum(['peak', 'lake', 'glacier']),
  label: z.string().min(1),
  position: PositionSchema,
  elevationM: z.number().nullable(),
  evidenceId: IdSchema,
});
export type Landmark = z.infer<typeof LandmarkSchema>;

/** A signpost on the route. */
export const GuidepostSchema = z.object({
  id: IdSchema,
  label: z.string().min(1),
  stageId: IdSchema,
  distanceM: DistanceSchema,
  position: PositionSchema,
  evidenceId: IdSchema,
});
export type Guidepost = z.infer<typeof GuidepostSchema>;

/** The avalanche bulletin as stored with the tour, for the regions the route crosses. */
export const AvalancheSchema = z.object({
  evidenceId: IdSchema,
  validFrom: InstantSchema,
  validUntil: InstantSchema,
  level: z.enum(['low', 'moderate', 'considerable', 'high', 'very_high']),
  subdivision: z.enum(['minus', 'neutral', 'plus']).nullable(),
  regions: z.array(z.object({ stageId: IdSchema, fromM: DistanceSchema, toM: DistanceSchema, name: z.string().min(1) })),
  problems: z.array(
    z.object({
      type: z.string().min(1),
      lowerBoundM: z.number().nullable(),
      aspects: z.array(z.string()),
      comment: z.string().nullable(),
    }),
  ),
});
export type Avalanche = z.infer<typeof AvalancheSchema>;

export interface TourExtras {
  places: Place[];
  exits: Exit[];
  coverageGaps?: CoverageGap[];
  coverageRuns?: CoverageRun[];
  landmarks?: Landmark[];
  guideposts?: Guidepost[];
  avalanche?: Avalanche;
  /** Set by stageView for a trek walked by day: the next stage as its own view, null on the last stage. */
  nextStage?: { tour: Tour; extras: TourExtras } | null;
  /** Huts, passes and stops of the stages after the next one (1-based stage numbers), so a question can name them. */
  laterPlaces?: { label: string; kind: 'hut' | 'pass' | 'transit_stop'; stage: number; evidenceId?: string; timetable?: Place['timetable'] }[];
}

export const NO_EXTRAS: TourExtras = { places: [], exits: [] };

function readList<T extends { stageId: string; distanceM: number; evidenceId: string }>(
  raw: unknown,
  schema: z.ZodType<T>,
  tour: Tour,
): T[] {
  if (!Array.isArray(raw)) return [];
  const stages = new Map(tour.stages.map((stage) => [stage.id, stage.distanceM]));
  const evidence = new Set(tour.evidence.map((entry) => entry.id));
  return raw.flatMap((item) => {
    const parsed = schema.safeParse(item);
    if (!parsed.success) return [];
    const length = stages.get(parsed.data.stageId);
    const fits = length !== undefined && parsed.data.distanceM <= length && evidence.has(parsed.data.evidenceId);
    return fits ? [parsed.data] : [];
  });
}

/** Places and ways off the route from the stored document, entry by entry; invalid entries are skipped. */
export function readExtras(document: unknown, tour: Tour): TourExtras {
  if (typeof document !== 'object' || document === null) return NO_EXTRAS;
  const raw = document as {
    places?: unknown;
    exits?: unknown;
    coverageGaps?: unknown;
    coverageRuns?: unknown;
    landmarks?: unknown;
    guideposts?: unknown;
    avalanche?: unknown;
  };
  const gaps = readList(
    Array.isArray(raw.coverageGaps)
      ? raw.coverageGaps.map((gap) => ({ ...(gap as object), distanceM: (gap as { toM?: unknown }).toM }))
      : undefined,
    CoverageGapSchema.extend({ distanceM: DistanceSchema }),
    tour,
  ).map(({ distanceM: _, ...gap }) => gap);
  const runs = readList(
    Array.isArray(raw.coverageRuns)
      ? raw.coverageRuns.map((run) => ({ ...(run as object), distanceM: (run as { toM?: unknown }).toM }))
      : undefined,
    CoverageRunSchema.extend({ distanceM: DistanceSchema }),
    tour,
  ).map(({ distanceM: _, ...run }) => run);
  const evidence = new Set(tour.evidence.map((entry) => entry.id));
  const stored = (Array.isArray(raw.landmarks) ? raw.landmarks : []).flatMap((item) => {
    const parsed = LandmarkSchema.safeParse(item);
    return parsed.success && evidence.has(parsed.data.evidenceId) ? [parsed.data] : [];
  });
  // named summits among the places along the route count too, for tours saved without a landmark list
  const named = new Set(stored.map((mark) => mark.label));
  const landmarks = [
    ...stored,
    ...(tour.pois ?? []).flatMap((poi): Landmark[] =>
      poi.kind === 'peak' && poi.name && !named.has(poi.name) && evidence.has(poi.evidenceId) && Boolean(named.add(poi.name))
        ? [{ id: poi.id, kind: 'peak', label: poi.name, position: poi.position, elevationM: poi.elevationM, evidenceId: poi.evidenceId }]
        : [],
    ),
  ];
  const guideposts = readList(raw.guideposts, GuidepostSchema, tour);
  const avalanche = AvalancheSchema.safeParse(raw.avalanche);
  return {
    places: readList(raw.places, PlaceSchema, tour),
    exits: readList(raw.exits, ExitSchema, tour),
    ...(gaps.length ? { coverageGaps: gaps } : {}),
    ...(runs.length ? { coverageRuns: runs } : {}),
    ...(landmarks.length ? { landmarks } : {}),
    ...(guideposts.length ? { guideposts } : {}),
    ...(avalanche.success && evidence.has(avalanche.data.evidenceId) ? { avalanche: avalanche.data } : {}),
  };
}
