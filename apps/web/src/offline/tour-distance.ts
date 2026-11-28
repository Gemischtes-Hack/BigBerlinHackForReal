/** Addresses a place by metres from the start of the whole tour, on top of the per-stage rules of @wander/contracts. */
import { instantAt, positionAt } from '@wander/contracts';
import type { Position, ProfileSample, Stage, Tour } from '@wander/contracts';

export function totalDistanceM(tour: Tour): number {
  return tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0);
}

/** Metres from the start of the tour to the start of each stage. */
export function stageOffsets(tour: Tour): Array<{ stage: Stage; offsetM: number }> {
  let offsetM = 0;
  return tour.stages.map((stage) => {
    const entry = { stage, offsetM };
    offsetM += stage.distanceM;
    return entry;
  });
}

export interface TourPosition {
  stage: Stage;
  stageDistanceM: number;
  position: Position;
  elevationM: number;
  /** Predicted passing time at the planned departure. */
  at: string;
  /** The profile sample nearest to this place, for the conditions stored there. */
  sample: ProfileSample;
}

export function locate(tour: Tour, tourDistanceM: number): TourPosition {
  const offsets = stageOffsets(tour);
  const clamped = Math.min(Math.max(tourDistanceM, 0), totalDistanceM(tour));
  const { stage, offsetM } = offsets.findLast((entry) => clamped >= entry.offsetM) ?? offsets[0]!;
  const d = Math.min(clamped - offsetM, stage.distanceM);

  const after = stage.profile.findIndex((sample) => sample.distanceM >= d);
  const b = stage.profile[Math.max(after, 0)] ?? stage.profile.at(-1)!;
  const a = stage.profile[Math.max(after - 1, 0)] ?? b;
  const span = b.distanceM - a.distanceM;
  const elevationM = span === 0 ? b.elevationM : a.elevationM + ((b.elevationM - a.elevationM) * (d - a.distanceM)) / span;
  const sample = d - a.distanceM <= b.distanceM - d ? a : b;

  return { stage, stageDistanceM: d, position: positionAt(stage, d), elevationM, at: instantAt(stage, d), sample };
}

export function routeBounds(tour: Tour): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const stage of tour.stages) {
    for (const [lon, lat] of stage.geometry.coordinates) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  return [west, south, east, north];
}
