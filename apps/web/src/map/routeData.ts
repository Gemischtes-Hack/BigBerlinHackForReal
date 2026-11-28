import { measureLine, severityIntervals, sliceLine, type MeasuredLine } from '../tour/geometry.ts';
import type { Hazard, HazardSeverity, LngLat, Stage } from '../tour/model.ts';

/** Route geometry split the way both renderers draw it. */
export interface RouteParts {
  line: MeasuredLine;
  /** Stages other than the active one, drawn subdued. */
  others: readonly (readonly LngLat[])[];
  /** Non-overlapping stretches coloured by their highest severity. */
  intervals: readonly { severity: HazardSeverity; coordinates: readonly LngLat[] }[];
  /** The selected hazard interval, if any. */
  selected: { hazard: Hazard; coordinates: readonly LngLat[] } | null;
}

export function routeParts(stages: readonly Stage[], stage: Stage, selectedHazardId: string | null): RouteParts {
  const line = measureLine(stage.coordinates, stage.distanceM);
  const hazard = stage.hazards.find((h) => h.id === selectedHazardId) ?? null;
  return {
    line,
    others: stages.filter((s) => s.id !== stage.id).map((s) => s.coordinates),
    intervals: severityIntervals(stage.hazards).map((interval) => ({
      severity: interval.severity,
      coordinates: sliceLine(line, interval.fromM, interval.toM),
    })),
    selected: hazard ? { hazard, coordinates: sliceLine(line, hazard.fromM, hazard.toM) } : null,
  };
}
