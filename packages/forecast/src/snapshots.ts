import type { Poi, PoiKind } from '@wander/contracts';
import type { Timeline } from './timeline.ts';

/** Spacing of forecast points kept with a saved tour, in metres along each stage. */
export const SNAPSHOT_SPACING_M = 2000;

/** Places a hiker asks the weather for by name; kept as their own forecast point when close to the route. */
const KEY_KINDS = new Set<PoiKind>(['hut', 'shelter', 'saddle', 'peak']);
const KEY_OFF_ROUTE_M = 200;

function nearestIndex(timeline: Timeline, from: number, to: number, distanceM: number): number {
  let best = from;
  for (let i = from; i < to; i += 1) {
    const point = timeline.points[i];
    const current = timeline.points[best];
    if (point && current && Math.abs(point.distanceM - distanceM) < Math.abs(current.distanceM - distanceM)) best = i;
  }
  return best;
}

/**
 * Timeline indexes that get a stored forecast: each stage's start and end,
 * a point every `spacingM`, and every hut, pass or summit on the route.
 * Sorted and without duplicates, so the saved tour stays small.
 */
export function snapshotIndexes(timeline: Timeline, pois: readonly Poi[] = [], spacingM = SNAPSHOT_SPACING_M): number[] {
  const picked = new Set<number>();
  for (const stage of timeline.stages) {
    if (stage.to <= stage.from) continue;
    picked.add(stage.from);
    picked.add(stage.to - 1);
    for (let d = spacingM; d < stage.distanceM; d += spacingM) picked.add(nearestIndex(timeline, stage.from, stage.to, d));
    for (const poi of pois) {
      if (poi.stageId !== stage.stageId || !KEY_KINDS.has(poi.kind) || poi.offRouteM > KEY_OFF_ROUTE_M) continue;
      picked.add(nearestIndex(timeline, stage.from, stage.to, poi.distanceM));
    }
  }
  return [...picked].sort((a, b) => a - b);
}
