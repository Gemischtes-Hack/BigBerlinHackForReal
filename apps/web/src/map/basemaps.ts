export const BASEMAPS = ['topo', 'aerial'] as const;
/** Simple vector tiles also provide a fallback if the primary map is unavailable. */
export type Basemap = (typeof BASEMAPS)[number] | 'simple';
export const DEFAULT_BASEMAP = 'topo';

export const BASEMAP_OPTIONS = [
  { value: 'topo', label: 'Einfach', description: 'Topografische Karte mit Wanderwegen und Höhenlinien' },
  { value: 'aerial', label: 'Satellit', description: 'Luft- oder Satellitenbild im verfügbaren Gebiet' },
] as const;

const satelliteTiles = import.meta.env['VITE_SATELLITE_TILE_URL'] as string | undefined;
const satelliteAttribution = import.meta.env['VITE_SATELLITE_ATTRIBUTION'] as string | undefined;
export const customSatellite = satelliteTiles && satelliteAttribution ? { tiles: satelliteTiles, attribution: satelliteAttribution } : null;

/** Limits of the default SWISSIMAGE source. The provider supplies the exact coverage. */
export const SWISS_BOUNDS = [5.75, 45.65, 10.7, 47.95] as const;

export function withinSwissImagery([west, south, east, north]: readonly [number, number, number, number]): boolean {
  return west >= SWISS_BOUNDS[0] && south >= SWISS_BOUNDS[1] && east <= SWISS_BOUNDS[2] && north <= SWISS_BOUNDS[3];
}
