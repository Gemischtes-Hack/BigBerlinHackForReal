import * as z from 'zod';

/** UTC instant in ISO 8601 with a trailing Z. Offsets such as +02:00 are rejected. */
export const InstantSchema = z.iso.datetime();
export type Instant = z.infer<typeof InstantSchema>;

/** Calendar date in the tour's time zone, YYYY-MM-DD. */
export const LocalDateSchema = z.iso.date();

export const IdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'Expected an id of letters, digits, dot, underscore or hyphen');

/**
 * Accepts region/city zone names only. Abbreviations and fixed offsets are
 * rejected because they lose daylight-saving rules.
 */
export function isIanaTimeZone(value: string): boolean {
  if (!value.includes('/')) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const TimeZoneSchema = z
  .string()
  .refine(isIanaTimeZone, { message: 'Expected an IANA time zone such as Europe/Zurich' });

/** GeoJSON position: [longitude, latitude] in WGS 84 degrees. Elevation lives in the profile. */
export const PositionSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export type Position = z.infer<typeof PositionSchema>;

export const LineStringSchema = z.object({
  type: z.literal('LineString'),
  coordinates: z.array(PositionSchema).min(2),
});
export type LineString = z.infer<typeof LineStringSchema>;

/** Distance in metres, measured along one stage from its start. */
export const DistanceSchema = z.number().min(0);

/** Half-open stretch of one stage. Tour validation checks fromM < toM <= stage.distanceM. */
export const stageIntervalShape = {
  stageId: IdSchema,
  fromM: DistanceSchema,
  toM: DistanceSchema,
};
export const StageIntervalSchema = z.object(stageIntervalShape);
export type StageInterval = z.infer<typeof StageIntervalSchema>;

const MS_PER_SECOND = 1000;

/** Formats epoch milliseconds as a whole-second UTC instant. */
export function toInstant(epochMs: number): Instant {
  const rounded = Math.round(epochMs / MS_PER_SECOND) * MS_PER_SECOND;
  return new Date(rounded).toISOString().replace('.000Z', 'Z');
}
