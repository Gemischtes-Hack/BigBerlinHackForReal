import { cumulativeLengthsM, pointAtLength } from './geo.ts';
import { toInstant } from './primitives.ts';
import type { Instant, Position } from './primitives.ts';
import type { Hazard, ProfileSample, Stage, Tour } from './tour.ts';

const MS_PER_MINUTE = 60_000;

/** Date and 24-hour time in the tour's zone. Use this for every time shown to the hiker. */
export function localTime(instant: Instant, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
}

export function findStage(tour: Tour, stageId: string): Stage {
  const stage = tour.stages.find((entry) => entry.id === stageId);
  if (stage === undefined) throw new Error(`Unknown stage "${stageId}"`);
  return stage;
}

function clampToStage(stage: Stage, distanceM: number): number {
  return Math.min(Math.max(distanceM, 0), stage.distanceM);
}

/**
 * Map position for a distance along the stage. `distanceM` is scaled onto the
 * drawn line, so the profile and the map agree even where the measured trail
 * length differs from the length of the simplified geometry.
 */
export function positionAt(stage: Stage, distanceM: number): Position {
  const coordinates = stage.geometry.coordinates;
  const cumulative = cumulativeLengthsM(coordinates);
  const lineLength = cumulative[cumulative.length - 1] ?? 0;
  return pointAtLength(coordinates, cumulative, (clampToStage(stage, distanceM) / stage.distanceM) * lineLength);
}

/** Coordinates of the stretch between two distances, for drawing a hazard on the map. */
export function sliceStageLine(stage: Stage, fromM: number, toM: number): Position[] {
  const coordinates = stage.geometry.coordinates;
  const cumulative = cumulativeLengthsM(coordinates);
  const lineLength = cumulative[cumulative.length - 1] ?? 0;
  const scale = lineLength / stage.distanceM;
  const start = clampToStage(stage, fromM) * scale;
  const end = clampToStage(stage, toM) * scale;

  const line: Position[] = [pointAtLength(coordinates, cumulative, start)];
  coordinates.forEach((position, index) => {
    const length = cumulative[index];
    if (length !== undefined && length > start && length < end) line.push([position[0], position[1]]);
  });
  line.push(pointAtLength(coordinates, cumulative, end));
  return line;
}

/** The profile sample closest to a distance, for showing conditions while scrubbing. */
export function nearestSample(stage: Stage, distanceM: number): ProfileSample {
  let best: ProfileSample | undefined;
  for (const sample of stage.profile) {
    if (best === undefined || Math.abs(sample.distanceM - distanceM) < Math.abs(best.distanceM - distanceM)) {
      best = sample;
    }
  }
  if (best === undefined) throw new Error(`Stage "${stage.id}" has no profile`);
  return best;
}

function epochMsAt(stage: Stage, distanceM: number): number {
  const target = clampToStage(stage, distanceM);
  const { profile } = stage;
  for (let i = 1; i < profile.length; i += 1) {
    const before = profile[i - 1];
    const after = profile[i];
    if (before === undefined || after === undefined) break;
    if (target <= after.distanceM) {
      const span = after.distanceM - before.distanceM;
      const t = span === 0 ? 0 : (target - before.distanceM) / span;
      return Date.parse(before.at) + (Date.parse(after.at) - Date.parse(before.at)) * t;
    }
  }
  return Date.parse(stage.arrivalAt);
}

/** Predicted arrival at a distance along the stage, interpolated between profile samples. */
export function instantAt(stage: Stage, distanceM: number): Instant {
  return toInstant(epochMsAt(stage, distanceM));
}

export interface HazardPassage {
  enterAt: Instant;
  exitAt: Instant;
  /** True when the walker is on the stretch while the hazard's window is open. */
  active: boolean;
}

/**
 * When the walker crosses a hazard and whether it applies then. Shifting the
 * departure moves the walker, not the hazard's window, so a timed hazard can
 * clear or appear.
 */
export function hazardPassage(tour: Tour, hazard: Hazard, options: { departureShiftMin?: number } = {}): HazardPassage {
  const stage = findStage(tour, hazard.stageId);
  const shift = (options.departureShiftMin ?? 0) * MS_PER_MINUTE;
  const enter = epochMsAt(stage, hazard.fromM) + shift;
  const exit = epochMsAt(stage, hazard.toM) + shift;
  const opens = hazard.window?.from == null ? Number.NEGATIVE_INFINITY : Date.parse(hazard.window.from);
  const closes = hazard.window?.until == null ? Number.POSITIVE_INFINITY : Date.parse(hazard.window.until);
  return { enterAt: toInstant(enter), exitAt: toInstant(exit), active: enter < closes && exit > opens };
}

export type TourFeatureProperties =
  | { feature: 'stage'; stageId: string; name: string; order: number }
  | { feature: 'hazard'; hazardId: string; stageId: string; category: string; severity: string; title: string }
  | { feature: 'waypoint'; name: string; elevationM: number }
  | { feature: 'stop'; foodId: string; stageId: string; kind: string; label: string; availability: string }
  | { feature: 'poi'; poiId: string; stageId: string; kind: string; name: string | null; distanceM: number; elevationM: number | null };

export interface TourFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: Position[] } | { type: 'Point'; coordinates: Position };
  properties: TourFeatureProperties;
}

export interface TourFeatureCollection {
  type: 'FeatureCollection';
  features: TourFeature[];
}

/** The tour as one GeoJSON source: stage lines, hazard stretches, waypoints, stops and places along the route. */
export function toGeoJson(tour: Tour): TourFeatureCollection {
  const features: TourFeature[] = [];
  tour.stages.forEach((stage, order) => {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: stage.geometry.coordinates },
      properties: { feature: 'stage', stageId: stage.id, name: stage.name, order },
    });
  });
  for (const hazard of tour.hazards) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: sliceStageLine(findStage(tour, hazard.stageId), hazard.fromM, hazard.toM),
      },
      properties: {
        feature: 'hazard',
        hazardId: hazard.id,
        stageId: hazard.stageId,
        category: hazard.category,
        severity: hazard.severity,
        title: hazard.title,
      },
    });
  }
  const lastStage = tour.stages[tour.stages.length - 1];
  const waypoints = [...tour.stages.map((stage) => stage.from), ...(lastStage === undefined ? [] : [lastStage.to])];
  for (const waypoint of waypoints) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: waypoint.position },
      properties: { feature: 'waypoint', name: waypoint.name, elevationM: waypoint.elevationM },
    });
  }
  for (const entry of tour.food) {
    if (entry.type !== 'stop') continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: entry.position },
      properties: {
        feature: 'stop',
        foodId: entry.id,
        stageId: entry.stageId,
        kind: entry.kind,
        label: entry.label,
        availability: entry.availability,
      },
    });
  }
  for (const poi of tour.pois ?? []) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: poi.position },
      properties: {
        feature: 'poi',
        poiId: poi.id,
        stageId: poi.stageId,
        kind: poi.kind,
        name: poi.name,
        distanceM: poi.distanceM,
        elevationM: poi.elevationM,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}
