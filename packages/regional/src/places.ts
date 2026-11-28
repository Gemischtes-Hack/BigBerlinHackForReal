import type { Poi, PoiDetails, PoiKind, Position } from '@wander/contracts';
import { haversineM } from '@wander/contracts';
import { projectOntoLine, runningLengthsM, toStageM } from './corridor.ts';

/** A tagged map object with one position (a node, or the centre of a way). */
export interface MappedPlace {
  /** Source object, e.g. "node/123". */
  ref: string;
  position: Position;
  tags: Record<string, string>;
}

/** The kind of place an OSM tag set describes, or null when it is not one the route shows. */
export function placeKind(tags: Readonly<Record<string, string>>): PoiKind | null {
  const tourism = tags['tourism'];
  const amenity = tags['amenity'];
  const natural = tags['natural'];
  if (tourism === 'alpine_hut' || tourism === 'wilderness_hut') return 'hut';
  if (amenity === 'shelter') return 'shelter';
  if (amenity === 'drinking_water' || amenity === 'water_point' || tags['man_made'] === 'water_tap') return 'water';
  if (natural === 'spring') return 'spring';
  if (natural === 'peak') return 'peak';
  if (natural === 'saddle' || tags['mountain_pass'] === 'yes') return 'saddle';
  if (tourism === 'viewpoint') return 'viewpoint';
  if (tags['emergency'] === 'phone' || amenity === 'emergency_phone') return 'emergency_phone';
  if (tourism === 'camp_site') return 'campsite';
  if (amenity === 'toilets') return 'toilet';
  if (amenity === 'restaurant' || amenity === 'cafe' || amenity === 'biergarten') return 'restaurant';
  if (tags['railway'] === 'station' || tags['railway'] === 'halt' || tags['aerialway'] === 'station' || tags['highway'] === 'bus_stop') return 'transport';
  if (amenity === 'parking' && !['private', 'customers', 'no'].includes(tags['access'] ?? '')) return 'parking';
  const shop = tags['shop'];
  if (shop === 'supermarket' || shop === 'convenience' || shop === 'bakery') return 'shop';
  return null;
}

/** How far from the route a place still counts as "along the route". */
export const PLACE_RADIUS_M: Record<PoiKind, number> = {
  hut: 500,
  shelter: 400,
  water: 300,
  spring: 300,
  peak: 150,
  saddle: 150,
  viewpoint: 200,
  toilet: 250,
  transport: 300,
  restaurant: 250,
  campsite: 400,
  parking: 300,
  shop: 250,
  emergency_phone: 400,
};
export const MAX_PLACE_RADIUS_M = Math.max(...Object.values(PLACE_RADIUS_M));

/** Kinds that crowd villages; only the nearest one per kilometre of route is kept. */
const DENSE = new Set<PoiKind>(['restaurant', 'shop', 'parking', 'toilet', 'transport']);
const DENSE_BUCKET_M = 1000;
const MAX_PLACES = 150;

const text = (value: string | undefined): string | null => (value === undefined || value.trim() === '' ? null : value.trim());

/** OSM `ele` values such as "3883", "3883 m" or "3883,5"; null when unreadable. */
export function readElevation(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > -500 && parsed < 9000 ? Math.round(parsed) : null;
}

function yesNo(value: string | undefined): boolean | null {
  if (value === 'yes') return true;
  if (value === 'no') return false;
  return null;
}

/** Only what the source states; nothing is inferred from a missing tag. */
export function placeDetails(kind: PoiKind, tags: Readonly<Record<string, string>>): PoiDetails | undefined {
  const details: PoiDetails = {};
  const opening = text(tags['opening_hours']);
  const website = text(tags['website'] ?? tags['contact:website'] ?? tags['url']);
  const phone = text(tags['phone'] ?? tags['contact:phone']);
  const seasonal = tags['seasonal'] === undefined ? null : tags['seasonal'] !== 'no';
  if (opening) details.openingHours = opening;
  if (website) details.website = website;
  if (phone) details.phone = phone;
  if (seasonal !== null) details.seasonal = seasonal;
  if (kind === 'water' || kind === 'spring') {
    const stated = yesNo(tags['drinking_water'] ?? tags['drinking_water:legal']);
    details.drinkable = stated ?? (tags['amenity'] === 'drinking_water' ? true : null);
  }
  return Object.keys(details).length === 0 ? undefined : details;
}

/** One stage line with the length the contract states for it. */
export interface StageLine {
  stageId: string;
  coordinates: Position[];
  /** The stage's `distanceM`; distances along the drawn line are scaled onto it. */
  distanceM: number;
}

/** Contract id for a map object, e.g. "poi-node-123". */
export const placeId = (ref: string): string => `poi-${ref.replace(/[^A-Za-z0-9]+/g, '-')}`.slice(0, 64);

interface Candidate {
  poi: Poi;
  stageIndex: number;
}

/**
 * Places near the stages, each assigned to the stage it lies closest to, with
 * the distance along that stage and the straight-line distance off it. Places
 * of the same kind and name close together (two bus stops of one station)
 * are kept once; kinds that crowd villages are thinned to one per kilometre.
 */
export function placesAlong(stages: readonly StageLine[], places: readonly MappedPlace[], evidenceId: string): Poi[] {
  const measured = stages.map((stage) => {
    const cum = runningLengthsM(stage.coordinates);
    return { stage, cum, lengthM: cum[cum.length - 1] ?? 0 };
  });
  const candidates: Candidate[] = [];
  const seenRefs = new Set<string>();
  for (const place of places) {
    if (seenRefs.has(place.ref)) continue;
    seenRefs.add(place.ref);
    const kind = placeKind(place.tags);
    if (kind === null) continue;
    let best: { stageIndex: number; alongM: number; offM: number } | null = null;
    measured.forEach((entry, stageIndex) => {
      if (entry.stage.coordinates.length === 0) return;
      const projection = projectOntoLine(place.position, entry.stage.coordinates, entry.cum);
      if (best === null || projection.offM < best.offM) best = { stageIndex, ...projection };
    });
    if (best === null) continue;
    const { stageIndex, alongM, offM } = best as { stageIndex: number; alongM: number; offM: number };
    if (offM > PLACE_RADIUS_M[kind]) continue;
    const entry = measured[stageIndex]!;
    const details = placeDetails(kind, place.tags);
    candidates.push({
      stageIndex,
      poi: {
        id: placeId(place.ref),
        kind,
        name: text(place.tags['name'] ?? place.tags['name:de']),
        position: [Math.round(place.position[0] * 1e6) / 1e6, Math.round(place.position[1] * 1e6) / 1e6],
        elevationM: readElevation(place.tags['ele']),
        stageId: entry.stage.stageId,
        distanceM: Math.round(toStageM(alongM, entry.lengthM, entry.stage.distanceM)),
        offRouteM: Math.round(offM),
        evidenceId,
        sourceRef: place.ref,
        ...(details ? { details } : {}),
      },
    });
  }

  // Closest first, so duplicates and thinning keep the place nearest the route.
  candidates.sort((a, b) => a.poi.offRouteM - b.poi.offRouteM);
  const kept: Candidate[] = [];
  const buckets = new Set<string>();
  for (const candidate of candidates) {
    const { poi } = candidate;
    const duplicate = kept.some(
      ({ poi: other }) =>
        other.kind === poi.kind &&
        haversineM(other.position, poi.position) < (poi.name !== null && other.name === poi.name ? 200 : 25),
    );
    if (duplicate) continue;
    if (DENSE.has(poi.kind)) {
      const bucket = `${poi.kind}:${poi.stageId}:${Math.floor(poi.distanceM / DENSE_BUCKET_M)}`;
      if (buckets.has(bucket)) continue;
      buckets.add(bucket);
    }
    kept.push(candidate);
  }
  return kept
    .sort((a, b) => a.stageIndex - b.stageIndex || a.poi.distanceM - b.poi.distanceM || a.poi.id.localeCompare(b.poi.id))
    .slice(0, MAX_PLACES)
    .map((candidate) => candidate.poi);
}
