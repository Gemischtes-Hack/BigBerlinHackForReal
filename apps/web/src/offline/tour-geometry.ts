/** Distance arithmetic over the provisional tour document. Positions are addressed by metres along the whole tour. */
import type { Hazard, ProvisionalTour, Stage } from './provisional-tour.ts';

type LonLat = [number, number];

function haversineM(a: LonLat, b: LonLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}

export interface StageSpan {
  stage: Stage;
  /** Metres from the start of the tour to the start of this stage. */
  offsetM: number;
  /** Cumulative metres along the stage for each coordinate, scaled to the stage's stated distance. */
  along: number[];
}

export function stageSpans(tour: ProvisionalTour): StageSpan[] {
  let offsetM = 0;
  return tour.stages.map((stage) => {
    const coordinates = stage.geometry.coordinates;
    const raw = [0];
    for (let i = 1; i < coordinates.length; i += 1) raw.push(raw[i - 1]! + haversineM(coordinates[i - 1]!, coordinates[i]!));
    const measured = raw.at(-1) || 1;
    const span = { stage, offsetM, along: raw.map((value) => (value / measured) * stage.distanceM) };
    offsetM += stage.distanceM;
    return span;
  });
}

export function totalDistanceM(tour: ProvisionalTour): number {
  return tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0);
}

function interpolate(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface RoutePosition {
  stage: Stage;
  lonLat: LonLat;
  elevationM: number | undefined;
  /** Predicted passing time, interpolated by distance within the stage. */
  at: string;
  stageDistanceM: number;
}

export function positionAt(tour: ProvisionalTour, distanceM: number): RoutePosition {
  const spans = stageSpans(tour);
  const clamped = Math.min(Math.max(distanceM, 0), totalDistanceM(tour));
  const span = spans.findLast((candidate) => clamped >= candidate.offsetM) ?? spans[0]!;
  const { stage, along } = span;
  const d = Math.min(clamped - span.offsetM, stage.distanceM);

  let i = along.findIndex((value) => value >= d);
  if (i <= 0) i = 1;
  const t = (d - along[i - 1]!) / (along[i]! - along[i - 1]! || 1);
  const from = stage.geometry.coordinates[i - 1]!;
  const to = stage.geometry.coordinates[i] ?? from;

  let elevationM: number | undefined;
  const after = stage.profile.findIndex((sample) => sample.distanceM >= d);
  if (after === 0) elevationM = stage.profile[0]!.elevationM;
  else if (after > 0) {
    const a = stage.profile[after - 1]!;
    const b = stage.profile[after]!;
    elevationM = interpolate(a.elevationM, b.elevationM, (d - a.distanceM) / (b.distanceM - a.distanceM || 1));
  } else elevationM = stage.profile.at(-1)?.elevationM;

  const start = Date.parse(stage.startsAt);
  const end = Date.parse(stage.endsAt);
  return {
    stage,
    lonLat: [interpolate(from[0], to[0], t), interpolate(from[1], to[1], t)],
    elevationM,
    at: new Date(interpolate(start, end, d / (stage.distanceM || 1))).toISOString(),
    stageDistanceM: d,
  };
}

/** The part of a stage's line that a hazard interval covers. */
export function hazardLine(span: StageSpan, hazard: Hazard): LonLat[] {
  const line: LonLat[] = [];
  span.along.forEach((value, i) => {
    if (value >= hazard.fromM && value <= hazard.toM) line.push(span.stage.geometry.coordinates[i]!);
  });
  return line;
}

export function routeBounds(tour: ProvisionalTour): [number, number, number, number] {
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
