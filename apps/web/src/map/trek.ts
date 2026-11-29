// A multi-stage tour as the maps draw it: every stage line (the walked one
// highlighted), hazard stretches on every stage, the huts between stages and
// named peaks around the route. Pure, so both renderers and tests share it.
import { sliceStageLine, type Hazard, type Position, type Stage } from '@wander/contracts';

/** What the trek is drawn from: a contract tour, or the map workspace's stages with their hazards. */
export interface TrekInput {
  stages: readonly Stage[];
  hazards: readonly Hazard[];
}

export type TrekFeature =
  | { type: 'Feature'; geometry: { type: 'LineString'; coordinates: Position[] }; properties: { trek: 'stage'; stageId: string; order: number; active: boolean } }
  | {
      type: 'Feature';
      geometry: { type: 'LineString'; coordinates: Position[] };
      properties: { trek: 'hazard'; hazardId: string; stageId: string; order: number; category: string; severity: string; active: boolean };
    };

export interface TrekCollection {
  type: 'FeatureCollection';
  features: TrekFeature[];
}

/** Where one stage ends and the next begins (a hut on a hut-to-hut trek), plus the start and the end. */
export interface TrekBoundary {
  kind: 'start' | 'hut' | 'end';
  position: Position;
  name: string;
  /** 1-based number of the stage that starts here; for the end, the last stage's number. */
  stage: number;
}

/** A named peak (or lake, glacier) near the route, as stored with the tour. */
export interface TrekLandmark {
  id: string;
  kind: string;
  label: string;
  position: Position;
  elevationM: number | null;
}

/**
 * Stage lines and hazard stretches of every stage. `activeStageId` is the
 * stage being walked; null highlights all stages (a tour seen as a whole).
 */
export function trekGeoJson(tour: TrekInput, activeStageId: string | null): TrekCollection {
  const order = new Map(tour.stages.map((stage, index) => [stage.id, index]));
  const active = (stageId: string) => activeStageId === null || stageId === activeStageId;
  const features: TrekFeature[] = tour.stages.map((stage, index) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: stage.geometry.coordinates },
    properties: { trek: 'stage', stageId: stage.id, order: index, active: active(stage.id) },
  }));
  for (const hazard of tour.hazards) {
    const stage = tour.stages.find((entry) => entry.id === hazard.stageId);
    if (!stage || hazard.toM <= hazard.fromM) continue;
    const coordinates = sliceStageLine(stage, hazard.fromM, hazard.toM);
    if (coordinates.length < 2) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates },
      properties: {
        trek: 'hazard',
        hazardId: hazard.id,
        stageId: hazard.stageId,
        order: order.get(hazard.stageId) ?? 0,
        category: hazard.category,
        severity: hazard.severity,
        active: active(hazard.stageId),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Start, the huts between stages (each with the number of the stage it starts) and the end. */
export function trekBoundaries(tour: TrekInput): TrekBoundary[] {
  const first = tour.stages[0];
  const last = tour.stages.at(-1);
  if (!first || !last) return [];
  return [
    { kind: 'start', position: first.from.position, name: first.from.name, stage: 1 },
    ...tour.stages.slice(1).map((stage, index): TrekBoundary => ({ kind: 'hut', position: stage.from.position, name: stage.from.name, stage: index + 2 })),
    { kind: 'end', position: last.to.position, name: last.to.name, stage: tour.stages.length },
  ];
}

const CATEGORY: Record<string, string> = {
  steep_trail: 'Steep terrain',
  exposure: 'Exposed',
  via_ferrata: 'Via ferrata',
  glacier: 'Glacier',
  scree: 'Scree',
  storm: 'Storm',
  lightning: 'Lightning',
  heat: 'Heat',
  cold: 'Cold',
  fog: 'Fog',
  darkness: 'Darkness',
  recent_snow: 'Fresh snow, avalanche-prone',
  rain_on_snow: 'Rain on snow',
  icing: 'Ice',
};

export interface HazardInfo {
  id: string;
  /** English kind of hazard, e.g. "Steep terrain". */
  kind: string;
  severity: 'Caution' | 'Hazard';
  /** As stored with the tour (the source's wording). */
  title: string;
  /** The stored detail cut to about two lines. */
  detail: string | null;
  stage: number;
  /** "Stage 2, km 0.5–1.3" */
  where: string;
  position: Position;
}

const km = (m: number) => (Math.round(m / 100) / 10).toFixed(1);

function shorten(text: string, max = 140): string {
  if (text.length <= max) return text;
  const sentence = text.slice(0, max).lastIndexOf('. ');
  if (sentence > 60) return text.slice(0, sentence + 1);
  return `${text.slice(0, max).replace(/\s+\S*$/, '')} …`;
}

/** What a tap on a hazard stretch shows. */
export function hazardInfo(tour: TrekInput, hazardId: string): HazardInfo | null {
  const hazard = tour.hazards.find((entry) => entry.id === hazardId);
  if (!hazard) return null;
  const index = tour.stages.findIndex((stage) => stage.id === hazard.stageId);
  const stage = tour.stages[index];
  if (!stage) return null;
  const line = sliceStageLine(stage, hazard.fromM, hazard.toM);
  return {
    id: hazard.id,
    kind: CATEGORY[hazard.category] ?? hazard.category.replace(/_/g, ' '),
    severity: hazard.severity === 'hazard' ? 'Hazard' : 'Caution',
    title: hazard.title,
    detail: hazard.detail ? shorten(hazard.detail) : null,
    stage: index + 1,
    where: `Stage ${index + 1}, km ${km(hazard.fromM)}–${km(hazard.toM)}`,
    position: line[Math.floor(line.length / 2)] ?? stage.from.position,
  };
}

export interface Placed {
  landmark: TrekLandmark;
  x: number;
  y: number;
  /** False: the triangle alone, its name would cover another one. */
  labelled: boolean;
}

/** Peaks drawn at most at once on a phone-sized map, and on a larger one. */
export const PEAKS_PHONE = 7;
export const PEAKS_WIDE = 14;
const LABEL_W = 92;
const LABEL_H = 30;
const TRIANGLE_PX = 14;

/**
 * Named peaks that fit on the map: the highest first, a name only where it
 * covers no other name or triangle, at most a handful on a phone. `taken`
 * are points already drawn (stage pins) that a name should not cover.
 */
export function placePeaks(
  landmarks: readonly TrekLandmark[],
  project: (position: Position) => { x: number; y: number },
  size: { width: number; height: number },
  taken: readonly { x: number; y: number }[] = [],
): Placed[] {
  const cap = size.width < 600 ? PEAKS_PHONE : PEAKS_WIDE;
  const peaks = landmarks
    .filter((mark) => mark.kind === 'peak')
    .sort((a, b) => (b.elevationM ?? -1) - (a.elevationM ?? -1) || a.label.localeCompare(b.label));
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = taken.map((point) => ({ x0: point.x - 14, y0: point.y - 14, x1: point.x + 14, y1: point.y + 14 }));
  const hits = (box: (typeof boxes)[number]) => boxes.some((other) => box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0);
  const placed: Placed[] = [];
  for (const landmark of peaks) {
    if (placed.length >= cap) break;
    const { x, y } = project(landmark.position);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > size.width || y > size.height) continue;
    const triangle = { x0: x - TRIANGLE_PX / 2, y0: y - TRIANGLE_PX / 2, x1: x + TRIANGLE_PX / 2, y1: y + TRIANGLE_PX / 2 };
    if (hits(triangle)) continue;
    const label = { x0: x - LABEL_W / 2, y0: y + TRIANGLE_PX / 2, x1: x + LABEL_W / 2, y1: y + TRIANGLE_PX / 2 + LABEL_H };
    const labelled = !hits(label) && label.x0 >= 0 && label.x1 <= size.width && label.y1 <= size.height;
    boxes.push(triangle);
    if (labelled) boxes.push(label);
    placed.push({ landmark, x, y, labelled });
  }
  return placed;
}

/**
 * The hazard stretch of another stage under a tap, for the Karte map (the
 * walked stage takes its taps along the route itself).
 */
export function hitOtherStageHazard(
  trek: TrekCollection,
  project: (position: Position) => { x: number; y: number },
  point: { x: number; y: number },
  tolerancePx: number,
): { hazardId: string; stageId: string } | null {
  let best: { hazardId: string; stageId: string; d: number } | null = null;
  for (const feature of trek.features) {
    if (feature.properties.trek !== 'hazard' || feature.properties.active) continue;
    const screen = feature.geometry.coordinates.map(project);
    for (let i = 1; i < screen.length; i += 1) {
      const a = screen[i - 1]!;
      const b = screen[i]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
      const d = Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
      if (d <= tolerancePx && (!best || d < best.d)) best = { hazardId: feature.properties.hazardId, stageId: feature.properties.stageId, d };
    }
  }
  return best && { hazardId: best.hazardId, stageId: best.stageId };
}
