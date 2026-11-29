import * as z from 'zod';
import { InstantSchema } from './primitives.ts';
import type { Tour } from './tour.ts';

/** Largest departure shift the start check accepts, in minutes either way. */
export const MAX_DEPARTURE_SHIFT_MIN = 720;

const ShiftSchema = z.number().int().min(-MAX_DEPARTURE_SHIFT_MIN).max(MAX_DEPARTURE_SHIFT_MIN);
/** 1-based stage of a multi-day tour; null when the hiker has not picked one. */
const StageNumberSchema = z.number().int().min(1).max(60).nullable();

/**
 * Per-tour choices that belong to the account, not to one device: the start
 * time moved from the planned one, and the stage to walk next. The account API
 * stores them beside the planned tour and serves the tour with them applied.
 */
export const TourSettingsSchema = z.object({
  departureShiftMin: ShiftSchema,
  stage: StageNumberSchema,
  /** Last change; null while the tour still has its planned settings. */
  updatedAt: InstantSchema.nullable(),
});
export type TourSettings = z.infer<typeof TourSettingsSchema>;

/** A change to some of the settings. At least one field. */
export const TourSettingsPatchSchema = z
  .object({ departureShiftMin: ShiftSchema.optional(), stage: StageNumberSchema.optional() })
  .strict()
  .refine((patch) => patch.departureShiftMin !== undefined || patch.stage !== undefined, 'Expected departureShiftMin or stage');
export type TourSettingsPatch = z.infer<typeof TourSettingsPatchSchema>;

export const DEFAULT_TOUR_SETTINGS: TourSettings = { departureShiftMin: 0, stage: null, updatedAt: null };

const shiftInstant = (at: string, ms: number) => new Date(Date.parse(at) + ms).toISOString().replace(/\.000Z$/, 'Z');

/**
 * The tour with its planned times moved by the stored shift: departure, arrival
 * and the predicted arrival at every profile sample. Hazard windows and daylight
 * do not depend on the hiker's schedule and stay.
 */
export function applyTourSettings(tour: Tour, settings: Pick<TourSettings, 'departureShiftMin'>): Tour {
  const ms = settings.departureShiftMin * 60_000;
  if (!ms) return tour;
  return {
    ...tour,
    stages: tour.stages.map((stage) => ({
      ...stage,
      departureAt: shiftInstant(stage.departureAt, ms),
      arrivalAt: shiftInstant(stage.arrivalAt, ms),
      profile: stage.profile.map((sample) => ({ ...sample, at: shiftInstant(sample.at, ms) })),
    })),
  };
}
