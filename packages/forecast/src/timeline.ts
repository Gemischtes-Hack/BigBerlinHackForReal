import { MS_PER_MINUTE, toMs } from './time.ts';
import type { Instant, Position, Tour } from '@wander/contracts';

export type Pace = 'normal' | 'leisurely' | 'child';

/**
 * Factor on walking time within a stage. ASSUMPTION (design.md P3): not
 * sourced yet, chosen so the three paces differ visibly. Needs team review.
 */
export const PACE_FACTORS: Readonly<Record<Pace, number>> = { normal: 1, leisurely: 1.25, child: 1.5 };

/** A planned stop at least this long is a night between hiking days. */
export const OVERNIGHT_STOP_MS = 6 * 60 * MS_PER_MINUTE;

export interface TimedPoint {
  /** Position of this point in the timeline, 0-based across all stages. */
  index: number;
  stageId: string;
  stageIndex: number;
  /** Metres from the start of the stage. */
  distanceM: number;
  elevationM: number;
  position: Position;
  /** Arrival at this point, epoch milliseconds. */
  atMs: number;
}

export interface TimedStage {
  stageId: string;
  departureMs: number;
  arrivalMs: number;
  distanceM: number;
  /** Index range of this stage's points in `Timeline.points`, end exclusive. */
  from: number;
  to: number;
}

export interface Timeline {
  pace: Pace;
  departureMs: number;
  arrivalMs: number;
  stages: TimedStage[];
  points: TimedPoint[];
}

export interface TimelineOptions {
  /** Departure of the first stage. Defaults to the tour's planned departure. */
  departureAt?: Instant | number;
  /** Added to the departure, in minutes. The 15-minute buttons and the slider set this. */
  departureShiftMin?: number;
  pace?: Pace;
}

/**
 * Every profile sample as a timed point. Walking time inside each stage is
 * scaled by the pace factor; stops between stages keep their planned length.
 */
export function buildTimeline(tour: Tour, options: TimelineOptions = {}): Timeline {
  const pace = options.pace ?? 'normal';
  const factor = PACE_FACTORS[pace];
  const firstStage = tour.stages[0];
  if (firstStage === undefined) throw new Error(`Tour "${tour.id}" has no stages`);

  const planned = Date.parse(firstStage.departureAt);
  const departureMs =
    (options.departureAt === undefined ? planned : toMs(options.departureAt)) +
    Math.round((options.departureShiftMin ?? 0) * MS_PER_MINUTE);

  const points: TimedPoint[] = [];
  const stages: TimedStage[] = [];
  let stageDeparture = departureMs;

  tour.stages.forEach((stage, stageIndex) => {
    const previous = tour.stages[stageIndex - 1];
    if (previous !== undefined) {
      const stopMs = Date.parse(stage.departureAt) - Date.parse(previous.arrivalAt);
      const previousArrival = stages[stageIndex - 1]?.arrivalMs ?? stageDeparture;
      stageDeparture = previousArrival + stopMs;
      // An overnight stop: the next day starts at its own planned time (moved
      // with the first departure), not later because the previous day was slow.
      if (stopMs >= OVERNIGHT_STOP_MS) {
        stageDeparture = Math.max(previousArrival, Date.parse(stage.departureAt) + (departureMs - planned));
      }
    }
    const plannedDeparture = Date.parse(stage.departureAt);
    const from = points.length;
    for (const sample of stage.profile) {
      const walkedMs = Date.parse(sample.at) - plannedDeparture;
      points.push({
        index: points.length,
        stageId: stage.id,
        stageIndex,
        distanceM: sample.distanceM,
        elevationM: sample.elevationM,
        position: sample.position,
        atMs: stageDeparture + Math.round(walkedMs * factor),
      });
    }
    const last = points[points.length - 1];
    stages.push({
      stageId: stage.id,
      departureMs: stageDeparture,
      arrivalMs: last?.atMs ?? stageDeparture,
      distanceM: stage.distanceM,
      from,
      to: points.length,
    });
  });

  return { pace, departureMs, arrivalMs: stages[stages.length - 1]?.arrivalMs ?? departureMs, stages, points };
}

/** Arrival at a distance along a stage, interpolated between its timed points. */
export function timeAt(timeline: Timeline, stageId: string, distanceM: number): number {
  const stage = timeline.stages.find((entry) => entry.stageId === stageId);
  if (stage === undefined) throw new Error(`Unknown stage "${stageId}"`);
  const target = Math.min(Math.max(distanceM, 0), stage.distanceM);
  for (let i = stage.from + 1; i < stage.to; i += 1) {
    const before = timeline.points[i - 1];
    const after = timeline.points[i];
    if (before === undefined || after === undefined) break;
    if (target <= after.distanceM) {
      const span = after.distanceM - before.distanceM;
      const t = span === 0 ? 0 : (target - before.distanceM) / span;
      return before.atMs + (after.atMs - before.atMs) * t;
    }
  }
  return stage.arrivalMs;
}

/**
 * The stretch a point stands for: halfway to its neighbours on the same
 * stage, so merged findings always have fromM < toM.
 */
export function pointStretch(timeline: Timeline, point: TimedPoint): { fromM: number; toM: number } {
  const stage = timeline.stages[point.stageIndex];
  const previous = timeline.points[point.index - 1];
  const next = timeline.points[point.index + 1];
  const fromM =
    previous === undefined || previous.stageId !== point.stageId ? 0 : (previous.distanceM + point.distanceM) / 2;
  const toM =
    next === undefined || next.stageId !== point.stageId
      ? (stage?.distanceM ?? point.distanceM)
      : (point.distanceM + next.distanceM) / 2;
  return { fromM, toM };
}
