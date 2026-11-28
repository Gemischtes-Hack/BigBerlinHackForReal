/**
 * PROVISIONAL shape of the tour document inside a pack (`tour.json`) and of the
 * map descriptor (`map.json`).
 *
 * tour-contract (lane B, issue #1) owns the real schema and the shared fixture.
 * The storage layer never looks inside these documents; only the offline
 * viewer and the example pack builder do, and both import from this file. On
 * integration, replace these types and `parseTour` with @wander/contracts.
 *
 * Conventions follow the tour-contract design: GeoJSON lon/lat, metres, UTC
 * instants, an IANA tour zone, profile samples and hazard intervals anchored
 * by distance along each stage.
 */

export const TOUR_SCHEMA = 'wander.tour/provisional-c1';
export const MAP_SCHEMA = 'wander.map/provisional-c1';

export interface ProfileSample {
  distanceM: number;
  elevationM: number;
}

export interface Hazard {
  id: string;
  kind: string;
  /** German label shown with an icon and the interval. */
  label: string;
  severity: 'caution' | 'hazard';
  fromM: number;
  toM: number;
  /** When the hiker is predicted to cross the interval. */
  from: string;
  to: string;
  evidenceId: string;
}

export interface Stage {
  id: string;
  name: string;
  geometry: { type: 'LineString'; coordinates: Array<[lon: number, lat: number]> };
  distanceM: number;
  ascentM: number;
  descentM: number;
  startsAt: string;
  endsAt: string;
  profile: ProfileSample[];
  hazards: Hazard[];
}

export type EvidenceStatus =
  /** The provider answered for this place and time. */
  | 'ok'
  /** The provider could not be reached when the tour was snapshotted. */
  | 'unavailable'
  /** The provider does not cover this region. */
  | 'unsupported-region';

export interface Evidence {
  id: string;
  kind: 'weather' | 'avalanche-bulletin' | 'daylight';
  stageId?: string;
  provider: string;
  /** Forecast model, kept distinct per source. */
  model?: string;
  status: EvidenceStatus;
  issuedAt?: string;
  /** When this device's copy was obtained from the provider. */
  retrievedAt?: string;
  validFrom?: string;
  validTo?: string;
  summary?: string;
  values?: {
    temperatureC?: number;
    windKmh?: number;
    gustKmh?: number;
    precipitationMm?: number;
    freezingLevelM?: number;
    dangerLevel?: number;
    sunrise?: string;
    sunset?: string;
  };
}

export interface ProvisionalTour {
  schema: typeof TOUR_SCHEMA;
  id: string;
  title: string;
  /** True for generated example data that must not be used for navigation. */
  synthetic: boolean;
  notice?: string;
  /** IANA zone of the route; all times are shown in it. */
  timeZone: string;
  departure: string;
  stages: Stage[];
  evidence: Evidence[];
}

export interface MapLayerDescriptor {
  /** Path template inside the pack, e.g. `tiles/map/{z}/{x}/{y}.png`. */
  tiles: string;
  tileSize: number;
  minzoom: number;
  maxzoom: number;
}

export interface MapDescriptor {
  schema: typeof MAP_SCHEMA;
  bounds: [west: number, south: number, east: number, north: number];
  basemap: MapLayerDescriptor;
  terrain: MapLayerDescriptor & { encoding: 'terrarium' | 'mapbox' };
  notice?: string;
}

export class TourReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TourReadError';
  }
}

/** Minimal structural check, so an incompatible document is explained instead of crashing the viewer. */
export function parseTour(input: unknown): ProvisionalTour {
  const doc = input as Partial<ProvisionalTour> | null;
  if (typeof doc !== 'object' || doc === null) throw new TourReadError('Tour-Dokument ist nicht lesbar.');
  if (doc.schema !== TOUR_SCHEMA) {
    throw new TourReadError(`Tour-Format ${JSON.stringify(doc.schema)} wird von dieser App-Version nicht gelesen (erwartet ${TOUR_SCHEMA}).`);
  }
  if (!Array.isArray(doc.stages) || doc.stages.length === 0 || !Array.isArray(doc.evidence) || typeof doc.timeZone !== 'string') {
    throw new TourReadError('Tour-Dokument ist unvollständig.');
  }
  return doc as ProvisionalTour;
}

export function parseMapDescriptor(input: unknown): MapDescriptor {
  const doc = input as Partial<MapDescriptor> | null;
  if (typeof doc !== 'object' || doc === null || doc.schema !== MAP_SCHEMA || !Array.isArray(doc.bounds) || !doc.basemap || !doc.terrain) {
    throw new TourReadError('Kartenbeschreibung des Pakets ist nicht lesbar.');
  }
  return doc as MapDescriptor;
}
