export const BASEMAPS = ['topo', 'aerial'] as const;
/** Simple vector tiles also provide a fallback if the primary map is unavailable. */
export type Basemap = (typeof BASEMAPS)[number] | 'simple';
export const DEFAULT_BASEMAP = 'topo';

export const BASEMAP_OPTIONS = [
  { value: 'topo', label: 'Einfach', description: 'Topografische Karte mit Wanderwegen und Höhenlinien' },
  { value: 'aerial', label: 'Satellit', description: 'Weltweite Satellitenkarte' },
] as const;

const maptilerKey = (import.meta.env['VITE_MAPTILER_KEY'] as string | undefined)?.trim();
export const satelliteTileJson = maptilerKey
  ? `https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=${encodeURIComponent(maptilerKey)}`
  : null;
