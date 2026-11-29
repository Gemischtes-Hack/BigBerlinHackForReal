import { colors, mix, parseHex, type ThemeName } from '@wander/theme';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { SOURCES } from '../style.ts';
import { metresPerPixel, renderSlope, type Rgba, type SlopePalette } from './slope.ts';

export type Camera = '2d' | '3d';

export interface TerrainInput {
  camera: Camera;
  slope: boolean;
  theme: ThemeName;
  /** The shared DEM protocol URL the contours already use; null when contours are unavailable. */
  demTiles: string | null;
}

export const SLOPE_PROTOCOL = 'wander-slope';
/** Alpine relief reads as relief on a phone-sized map only when slightly lifted. */
export const TERRAIN_EXAGGERATION = 1.4;
/** The source id of the 3D surface; separate from the hillshade source, as MapLibre recommends. */
export const TERRAIN_SOURCE = 'terrain-dem';
/** Stronger shading in 3D, where it carries the shape of the slopes the camera looks across. */
const HILLSHADE_3D = 0.5;
const SLOPE_ALPHA = 150;

export function slopePalette(theme: ThemeName): SlopePalette {
  const rgba = (hex: string): Rgba => [...parseHex(hex), SLOPE_ALPHA];
  return { steep: rgba(colors[theme].caution), verySteep: rgba(colors[theme].hazard) };
}

/** Adds the 3D terrain and the slope-class overlay to a style built by buildStyle. */
export function withTerrain(style: StyleSpecification, { camera, slope, theme, demTiles }: TerrainInput): StyleSpecification {
  if (!demTiles) return style;
  const sources = { ...style.sources };
  let layers = [...style.layers];
  let terrain: StyleSpecification['terrain'];
  let sky: StyleSpecification['sky'];

  if (camera === '3d') {
    // MapLibre loads the surface tiles itself, straight from the keyless
    // source and in parallel. Routed through the contour plugin's shared
    // protocol they queued behind contour work in one worker, and the tilted
    // map stayed flat until they arrived.
    sources[TERRAIN_SOURCE] = {
      type: 'raster-dem',
      encoding: 'terrarium',
      tiles: [SOURCES.elevation.tiles],
      tileSize: 256,
      maxzoom: SOURCES.elevation.maxzoom,
    };
    terrain = { source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION };
    sky = skyFor(theme);
    layers = layers.map((layer) =>
      layer.type === 'hillshade' ? { ...layer, paint: { ...layer.paint, 'hillshade-exaggeration': HILLSHADE_3D } } : layer,
    );
  }

  if (slope) {
    sources['slope'] = {
      type: 'raster',
      tiles: [`${SLOPE_PROTOCOL}://{z}/{x}/{y}?theme=${theme}`],
      tileSize: 256,
      maxzoom: SOURCES.elevation.maxzoom,
    };
    const layer: LayerSpecification = {
      id: 'slope-classes',
      type: 'raster',
      source: 'slope',
      minzoom: 11,
      paint: { 'raster-opacity': 0.85, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 },
    };
    // Below roads, paths and the route, so the route stays on top.
    const before = layers.findIndex((l) => l.id === 'roads');
    layers.splice(before < 0 ? layers.length : before, 0, layer);
  }

  return { ...style, sources, layers, ...(terrain ? { terrain } : {}), ...(sky ? { sky } : {}) };
}

/** A sky above the horizon and haze over distant ridges, so the tilted view reads as a landscape. */
export function skyFor(theme: ThemeName): NonNullable<StyleSpecification['sky']> {
  const c = colors[theme];
  const dark = theme === 'dark';
  return {
    'sky-color': dark ? '#16222D' : '#8DB8D8',
    'horizon-color': dark ? mix(c.land, '#3A4B59', 0.6) : mix(c.land, '#FFFFFF', 0.55),
    'fog-color': dark ? mix(c.land, '#3A4B59', 0.4) : mix(c.land, '#FFFFFF', 0.4),
    'sky-horizon-blend': 0.6,
    'horizon-fog-blend': 0.7,
    'fog-ground-blend': 0.75,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 8, 0.8, 13, 0.35, 15, 0],
  } as NonNullable<StyleSpecification['sky']>;
}

/** Loads a terrarium tile and returns it coloured by slope class as PNG bytes. */
export async function loadSlopeTile(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const match = /^wander-slope:\/\/(\d+)\/(\d+)\/(\d+)\?theme=(light|dark)$/.exec(url);
  if (!match) throw new Error(`Unknown slope tile ${url}`);
  const [z, x, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const theme = match[4] as ThemeName;
  const source = SOURCES.elevation.tiles.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  const response = await fetch(source, { signal });
  if (!response.ok) throw new Error(`Elevation tile ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D canvas for slope tiles');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const coloured = renderSlope(data, canvas.width, canvas.height, metresPerPixel(z, y, canvas.width), slopePalette(theme));
  context.putImageData(new ImageData(coloured, canvas.width, canvas.height), 0, 0);
  const png = await canvas.convertToBlob({ type: 'image/png' });
  return png.arrayBuffer();
}
