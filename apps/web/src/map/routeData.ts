import { sliceStageLine } from '@wander/contracts';
import { measureLine, severityIntervals, type MeasuredLine } from '../tour/geometry.ts';
import type { Hazard, HazardSeverity, LngLat, Stage } from '../tour/model.ts';
import { trekGeoJson, type TrekCollection } from './trek.ts';

/** Route geometry split the way both renderers draw it. */
export interface RouteParts {
  /** The active stage with per-vertex distances, for finding the place under a tap. */
  line: MeasuredLine;
  /** Stages other than the active one, drawn subdued. */
  others: readonly (readonly LngLat[])[];
  /** Non-overlapping stretches coloured by their highest severity. */
  intervals: readonly { severity: HazardSeverity; coordinates: readonly LngLat[] }[];
  /** The selected hazard interval, if any. */
  selected: { hazard: Hazard; coordinates: readonly LngLat[] } | null;
  /** Every stage with its hazard stretches, the active one marked (trek.ts). */
  trek?: TrekCollection;
}

export function routeParts(stages: readonly Stage[], stage: Stage, selectedHazardId: string | null): RouteParts {
  const line = measureLine(stage.geometry.coordinates, stage.distanceM);
  const hazard = stage.hazards.find((h) => h.id === selectedHazardId) ?? null;
  return {
    line,
    others: stages.filter((s) => s.id !== stage.id).map((s) => s.geometry.coordinates),
    intervals: severityIntervals(stage.hazards).map((interval) => ({
      severity: interval.severity,
      coordinates: sliceStageLine(stage, interval.fromM, interval.toM),
    })),
    selected: hazard ? { hazard, coordinates: sliceStageLine(stage, hazard.fromM, hazard.toM) } : null,
    trek: trekGeoJson({ stages, hazards: stages.flatMap((entry) => entry.hazards) }, stage.id),
  };
}
