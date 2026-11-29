import type { Point } from '../tour/geometry.ts';
import type { LngLat, Poi } from '../tour/model.ts';
import { POI_PRIORITY } from '../ui/poi.tsx';

/** Centre-to-centre distance place markers keep from each other and from hazard markers. */
const POI_SPACING_PX = 30;
/** Zoomed out further than this, only the places a hiker plans around are drawn. */
export const isPoiOverview = (metresPerPixel: number) => metresPerPixel > 25;
const OVERVIEW_MAX_PRIORITY = POI_PRIORITY.peak;

/**
 * Places that fit on screen at the current zoom: higher-priority kinds win
 * where markers would overlap. The list "Entlang der Route" reaches all of them.
 */
export function visiblePois(
  pois: readonly Poi[],
  project: (lngLat: LngLat) => Point,
  taken: readonly Point[],
  metresPerPixel: number,
  selectedId: string | undefined,
): Poi[] {
  const overview = isPoiOverview(metresPerPixel);
  const ordered = [...pois].sort(
    (a, b) => Number(b.id === selectedId) - Number(a.id === selectedId) || POI_PRIORITY[a.kind] - POI_PRIORITY[b.kind] || a.offRouteM - b.offRouteM,
  );
  const placed = [...taken];
  const shown: Poi[] = [];
  for (const poi of ordered) {
    if (poi.id !== selectedId && overview && POI_PRIORITY[poi.kind] > OVERVIEW_MAX_PRIORITY) continue;
    const point = project(poi.position);
    if (poi.id !== selectedId && placed.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < POI_SPACING_PX)) continue;
    placed.push(point);
    shown.push(poi);
  }
  return shown;
}
