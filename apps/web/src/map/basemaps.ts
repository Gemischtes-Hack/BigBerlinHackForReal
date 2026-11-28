/**
 * The basemaps a hiker can choose from. Kept free of MapLibre so the layer
 * switcher can use it without loading the map chunk.
 *
 * Every source is keyless and may be used in a web app under its terms:
 * - OpenTopoMap: CC BY-SA, free for embedding as long as the server is not
 *   loaded with bulk downloads (opentopomap.org/about).
 * - swisstopo (Landeskarte, SWISSIMAGE): free under the FSDI terms of use,
 *   fair use covers web apps with about 20 000 users a day, credit „© swisstopo“.
 * - OpenFreeMap vector tiles: free without key, © OpenMapTiles, © OpenStreetMap.
 */
export const BASEMAPS = ['topo', 'swisstopo', 'aerial', 'simple'] as const;
export type Basemap = (typeof BASEMAPS)[number];

/** Opens on the most informative map that covers every region. */
export const DEFAULT_BASEMAP: Basemap = 'topo';

export interface BasemapOption {
  value: Basemap;
  label: string;
  /** One line for the tooltip and the screen reader. */
  description: string;
  /** Only drawn inside Switzerland; elsewhere the topographic map shows through. */
  swissOnly: boolean;
}

export const BASEMAP_OPTIONS: readonly BasemapOption[] = [
  {
    value: 'topo',
    label: 'Topo',
    description: 'Topografische Karte mit Wanderwegen, Höhenlinien und Hütten (OpenTopoMap, weltweit)',
    swissOnly: false,
  },
  {
    value: 'swisstopo',
    label: 'Swisstopo',
    description: 'Landeskarte der Schweiz, sehr genau (nur Schweiz, sonst Topo)',
    swissOnly: true,
  },
  {
    value: 'aerial',
    label: 'Luftbild',
    description: 'Luftbild von swisstopo mit Wegen und Namen, in der Schweiz besonders scharf',
    swissOnly: false,
  },
  {
    value: 'simple',
    label: 'Einfach',
    description: 'Ruhige Vektorkarte mit Höhenlinien in den Farben der App (weltweit)',
    swissOnly: false,
  },
];

/**
 * Where the swisstopo tiles carry map content: Switzerland and Liechtenstein
 * with the border strips of the national map. Outside it they are blank.
 */
export const SWISS_BOUNDS: readonly [number, number, number, number] = [5.75, 45.65, 10.7, 47.95];

/** True when a [west, south, east, north] box touches the swisstopo coverage. */
export function touchesSwitzerland([west, south, east, north]: readonly [number, number, number, number]): boolean {
  const [w, s, e, n] = SWISS_BOUNDS;
  return west <= e && east >= w && south <= n && north >= s;
}
