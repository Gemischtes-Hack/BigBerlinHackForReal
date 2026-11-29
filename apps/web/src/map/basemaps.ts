export const BASEMAPS = ['topo', 'aerial'] as const;
/** Simple vector tiles also provide a fallback if the primary map is unavailable. */
export type Basemap = (typeof BASEMAPS)[number] | 'simple';
export const DEFAULT_BASEMAP = 'topo';

export const BASEMAP_OPTIONS = [
  { value: 'topo', label: 'Topo', description: 'Topographic map with hiking trails and contour lines' },
  { value: 'aerial', label: 'Satellite', description: 'Worldwide satellite map' },
] as const;

const maptilerKey = (import.meta.env['VITE_MAPTILER_KEY'] as string | undefined)?.trim();
/** MapTiler satellite when a key is set; without one the map uses Esri World Imagery, which needs no key. */
export const satelliteTileJson = maptilerKey
  ? `https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=${encodeURIComponent(maptilerKey)}`
  : null;

export const ESRI_IMAGERY = {
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
  tileSize: 256,
  maxzoom: 19,
  attribution: 'Imagery: <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri, Maxar, Earthstar Geographics</a>',
} as const;
