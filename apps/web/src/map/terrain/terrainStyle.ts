import { colors, parseHex, type ThemeName } from '@wander/theme';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { SOURCES } from '../style.ts';
import { metresPerPixel, renderSlope, type Rgba, type SlopePalette } from './slope.ts';

export type Camera = '2d' | '3d';

export interface TerrainInput {
  camera: Camera;
  slope: boolean;
  theme: ThemeName;
  /** The shared DEM protocol URL the contours already use; null when unavailable. */
  demTiles: string | null;
}

export const SLOPE_PROTOCOL = 'wander-slope';
export const TERRAIN_EXAGGERATION = 1.3;
const SLOPE_ALPHA = 150;

export function slopePalette(theme: ThemeName): SlopePalette {
  const rgba = (hex: string): Rgba => [...parseHex(hex), SLOPE_ALPHA];
  return { steep: rgba(colors[theme].caution), verySteep: rgba(colors[theme].hazard) };
}

/** Adds the 3D terrain and the slope-class overlay to a style built by buildStyle. */
export function withTerrain(style: StyleSpecification, { camera, slope, theme, demTiles }: TerrainInput): StyleSpecification {
  if (!demTiles) return style;
  const sources = { ...style.sources };
  const layers = [...style.layers];
  let terrain: StyleSpecification['terrain'];

  if (camera === '3d') {
    // A separate source from the hillshade one, as MapLibre recommends.
    sources['terrain-dem'] = {
      type: 'raster-dem',
      encoding: 'terrarium',
      tiles: [demTiles],
      tileSize: 256,
      maxzoom: SOURCES.elevation.maxzoom,
    };
    terrain = { source: 'terrain-dem', exaggeration: TERRAIN_EXAGGERATION };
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

  return { ...style, sources, layers, ...(terrain ? { terrain } : {}) };
}

/** Loads a terrarium tile and returns it coloured by slope class as PNG bytes. */
export async function loadSlopeTile(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const match = /^wander-slope:\/\/(\d+)\/(\d+)\/(\d+)\?theme=(light|dark)$/.exec(url);
  if (!match) throw new Error(`Unknown slope tile ${url}`);
  const [z, x, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const theme = match[4] as ThemeName;
  const { canvas } = await slopeTile(z, x, y, theme, signal);

  const png = await canvas.convertToBlob({ type: 'image/png' });
  return png.arrayBuffer();
}

/** Slope pixels from the independent elevation model, used by both renderers. */
export async function slopeTile(z: number, x: number, y: number, theme: ThemeName, signal: AbortSignal) {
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
  return { canvas, pixels: coloured };
}
