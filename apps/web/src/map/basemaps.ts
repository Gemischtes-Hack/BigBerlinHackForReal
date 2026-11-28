export const BASEMAPS = ['topo', 'aerial'] as const;
/** Simple vector tiles also provide a fallback if the primary map is unavailable. */
export type Basemap = (typeof BASEMAPS)[number] | 'simple';
export const DEFAULT_BASEMAP = 'topo';

export const BASEMAP_OPTIONS = [
  { value: 'topo', label: 'Einfach', description: 'Topografische Karte mit Wanderwegen und Höhenlinien' },
  { value: 'aerial', label: 'Satellit', description: 'Weltweite Satellitenkarte' },
] as const;

const satelliteTiles = import.meta.env['VITE_SATELLITE_TILE_URL'] as string | undefined;
const satelliteAttribution = import.meta.env['VITE_SATELLITE_ATTRIBUTION'] as string | undefined;
export const customSatellite = satelliteTiles && satelliteAttribution ? { tiles: satelliteTiles, attribution: satelliteAttribution } : null;

export const googleSatelliteKey = (import.meta.env['VITE_GOOGLE_MAPS_BROWSER_KEY'] as string | undefined)?.trim() ?? '';
