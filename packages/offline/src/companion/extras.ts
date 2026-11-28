import * as z from 'zod';
import { DistanceSchema, IdSchema, LineStringSchema, PositionSchema, WaypointSchema } from '@wander/contracts';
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

export interface TourExtras {
  places: Place[];
  exits: Exit[];
  coverageGaps?: CoverageGap[];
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
  const raw = document as { places?: unknown; exits?: unknown; coverageGaps?: unknown };
  const gaps = readList(
    Array.isArray(raw.coverageGaps)
      ? raw.coverageGaps.map((gap) => ({ ...(gap as object), distanceM: (gap as { toM?: unknown }).toM }))
      : undefined,
    CoverageGapSchema.extend({ distanceM: DistanceSchema }),
    tour,
  ).map(({ distanceM: _, ...gap }) => gap);
  return {
    places: readList(raw.places, PlaceSchema, tour),
    exits: readList(raw.exits, ExitSchema, tour),
    ...(gaps.length ? { coverageGaps: gaps } : {}),
  };
}
