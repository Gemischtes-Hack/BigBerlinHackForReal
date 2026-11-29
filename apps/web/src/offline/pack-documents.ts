/**
 * Documents inside a pack that @wander/contracts does not define yet. The
 * contract covers the tour (`tour.json`) and its overlay (`route.geojson`) and
 * names the asset kinds `basemap`, `terrain` and `bulletin` without a format.
 * Until those are agreed with lanes A and B, the offline lane reads and writes
 * the two shapes below. Both are PROVISIONAL.
 */

export const MAP_SCHEMA = 'wander.map/provisional-c1';
export const BULLETIN_SCHEMA = 'wander.bulletin/provisional-c1';

/** Pack paths of the documents a viewer opens by name. */
export const PACK_PATHS = {
  tour: 'tour.json',
  route: 'route.geojson',
  map: 'map.json',
  bulletin: 'bulletin.json',
  supplies: 'supplies.json',
  seasonal: 'seasonal.json',
  briefing: 'briefing.json',
} as const;

export interface MapLayerDescriptor {
  /** Path template inside the pack, e.g. `tiles/map/{z}/{x}/{y}.png`. */
  tiles: string;
  tileSize: number;
  minzoom: number;
  maxzoom: number;
}

/** Tells a map which tile layers the pack carries and where they are valid. */
export interface MapDescriptor {
  schema: typeof MAP_SCHEMA;
  bounds: [west: number, south: number, east: number, north: number];
  basemap: MapLayerDescriptor & { format?: 'raster' | 'vector' };
  terrain?: MapLayerDescriptor & { encoding: 'terrarium' | 'mapbox' };
  /** True when tiles are generated example data. */
  synthetic: boolean;
  notice: string | null;
}

/**
 * A regional avalanche bulletin as saved with the tour. Status and timestamps
 * follow the evidence fields of the contract so both read alike.
 */
export interface PackBulletin {
  schema: typeof BULLETIN_SCHEMA;
  synthetic: boolean;
  provider: { id: string; name: string };
  region: string;
  status: 'ok' | 'unavailable' | 'unsupported_region' | 'not_checked';
  /** When the provider was asked. */
  checkedAt: string;
  issuedAt: string | null;
  valid: { from: string; until: string } | null;
  dangerLevel: 1 | 2 | 3 | 4 | 5 | null;
  headline: string | null;
  /** German note; for a missing bulletin, the reason. */
  detail: string | null;
}

export class PackDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PackDocumentError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readMapDescriptor(input: unknown): MapDescriptor {
  if (!isRecord(input) || input.schema !== MAP_SCHEMA || !Array.isArray(input.bounds) || !isRecord(input.basemap) || (input.terrain !== undefined && !isRecord(input.terrain))) {
    throw new PackDocumentError('Die Kartenbeschreibung dieses Pakets ist nicht lesbar.');
  }
  return input as unknown as MapDescriptor;
}

export function readBulletin(input: unknown): PackBulletin {
  if (!isRecord(input) || input.schema !== BULLETIN_SCHEMA || !isRecord(input.provider) || typeof input.status !== 'string' || typeof input.checkedAt !== 'string') {
    throw new PackDocumentError('Das Lawinenbulletin dieses Pakets ist nicht lesbar.');
  }
  return input as unknown as PackBulletin;
}
