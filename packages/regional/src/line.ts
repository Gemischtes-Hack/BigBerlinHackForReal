import type { Position, Tour } from '@wander/contracts';
import { haversineM } from '@wander/contracts';

function cumulativeLengthsM(positions: readonly Position[]): number[] {
  let total = 0;
  return positions.map((position, i) => (total += i === 0 ? 0 : haversineM(positions[i - 1] as Position, position)));
}

/** One stage of a route as a plain line with running distance in metres. */
export interface LineStage {
  stageId: string;
  positions: Position[];
  cumM: number[];
}

export interface RouteLine {
  /** IANA zone of the route; used where no region states its own zone. */
  timeZone: string;
  stages: LineStage[];
}

export interface LineInterval {
  stageId: string;
  fromM: number;
  toM: number;
}

export function lineStage(stageId: string, positions: Position[]): LineStage {
  return { stageId, positions, cumM: cumulativeLengthsM(positions) };
}

export function lineFromTour(tour: Tour): RouteLine {
  return {
    timeZone: tour.timeZone,
    stages: tour.stages.map((stage) => lineStage(stage.id, stage.profile.map((sample) => sample.position))),
  };
}

export function lineBbox(line: RouteLine): [number, number, number, number] {
  const all = line.stages.flatMap((stage) => stage.positions);
  const lons = all.map((p) => p[0]);
  const lats = all.map((p) => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

function inRing(position: Position, ring: readonly Position[]): boolean {
  const [x, y] = position;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i] as Position;
    const b = ring[j] as Position;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Polygons as GeoJSON MultiPolygon coordinates: polygon → rings → positions; first ring is the outer one. */
export function inPolygons(position: Position, polygons: readonly Position[][][]): boolean {
  return polygons.some((polygon) => {
    const [outer, ...holes] = polygon;
    return outer !== undefined && inRing(position, outer) && !holes.some((hole) => inRing(position, hole));
  });
}

/**
 * Splits every stage into runs of equal key. `keyOf` returns null for "no
 * match"; runs are measured from midpoint to midpoint between vertices.
 */
export function runs<K>(line: RouteLine, keyOf: (position: Position) => K, same: (a: K, b: K) => boolean): Array<LineInterval & { key: K }> {
  const out: Array<LineInterval & { key: K }> = [];
  for (const stage of line.stages) {
    const keys = stage.positions.map(keyOf);
    const total = stage.cumM[stage.cumM.length - 1] ?? 0;
    const edge = (i: number): number =>
      i <= 0 ? 0 : i >= stage.positions.length ? total : ((stage.cumM[i - 1] as number) + (stage.cumM[i] as number)) / 2;
    let start = 0;
    for (let i = 1; i <= keys.length; i += 1) {
      if (i === keys.length || !same(keys[i] as K, keys[start] as K)) {
        out.push({ stageId: stage.stageId, fromM: edge(start), toM: edge(i), key: keys[start] as K });
        start = i;
      }
    }
  }
  return out;
}

/** Nearest vertex of the line to a point: distance in metres and where along which stage. */
export function nearestOnLine(line: RouteLine, point: Position): { stageId: string; alongM: number; distanceM: number } {
  let best = { stageId: '', alongM: 0, distanceM: Number.POSITIVE_INFINITY };
  for (const stage of line.stages) {
    stage.positions.forEach((position, i) => {
      const d = haversineM(position, point);
      if (d < best.distanceM) best = { stageId: stage.stageId, alongM: stage.cumM[i] as number, distanceM: d };
    });
  }
  return best;
}

/** Local date and clock time of an instant in a zone, e.g. "2026-11-29 17:00". */
export function localDateTime(instantMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instantMs));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}
