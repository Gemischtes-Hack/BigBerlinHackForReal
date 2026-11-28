/**
 * Synthetic terrain around Zermatt for the keyless example pack.
 *
 * The heights come from a formula, not from a survey. They rise from the
 * village to Schwarzsee so the example profile and the hillshade agree, and
 * that is all they claim. Real map and terrain tiles replace this once a
 * provider's offline redistribution rights are confirmed (docs/architecture.md).
 */
import { encodePng } from './png.ts';

export const TILE_SIZE = 256;
const ZERMATT = { lon: 7.7491, lat: 46.0207 };
const KM_PER_DEG_LAT = 111.19;
const KM_PER_DEG_LON = 111.32 * Math.cos((ZERMATT.lat * Math.PI) / 180);
/** Unit vector from Zermatt towards Schwarzsee in local kilometres. */
const UP_VALLEY = { x: -0.678, y: -0.735 };

/** Synthetic height in metres at a WGS84 position. */
export function elevationAt(lon: number, lat: number): number {
  const x = (lon - ZERMATT.lon) * KM_PER_DEG_LON;
  const y = (lat - ZERMATT.lat) * KM_PER_DEG_LAT;
  const along = x * UP_VALLEY.x + y * UP_VALLEY.y;
  const across = x * -UP_VALLEY.y + y * UP_VALLEY.x;
  const floor = 1608 + (along >= 0 ? 222.6 : 60) * along;
  const walls = (150 * across * across) / (1 + 0.12 * across * across);
  const relief = 34 * Math.sin(1.7 * x + 0.6) * Math.cos(2.3 * y - 1.1) + 16 * Math.sin(4.1 * x - 3.3 * y);
  return floor + walls + relief;
}

export function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * 2 ** zoom;
}

export function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom;
}

function tileXToLon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}

function tileYToLat(y: number, zoom: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** zoom))) * 180) / Math.PI;
}

export type Bounds = [west: number, south: number, east: number, north: number];

/** Every tile that intersects the bounds at one zoom level. */
export function tilesCovering(bounds: Bounds, zoom: number): Array<{ z: number; x: number; y: number }> {
  const [west, south, east, north] = bounds;
  const tiles = [];
  for (let x = Math.floor(lonToTileX(west, zoom)); x <= Math.floor(lonToTileX(east, zoom)); x += 1) {
    for (let y = Math.floor(latToTileY(north, zoom)); y <= Math.floor(latToTileY(south, zoom)); y += 1) {
      tiles.push({ z: zoom, x, y });
    }
  }
  return tiles;
}

/** Heights on the pixel corners of a tile: (size + 1)² samples. */
function sampleTile(z: number, x: number, y: number): Float64Array {
  const side = TILE_SIZE + 1;
  const heights = new Float64Array(side * side);
  for (let row = 0; row < side; row += 1) {
    const lat = tileYToLat(y + row / TILE_SIZE, z);
    for (let col = 0; col < side; col += 1) {
      heights[row * side + col] = elevationAt(tileXToLon(x + col / TILE_SIZE, z), lat);
    }
  }
  return heights;
}

type Rgb = [number, number, number];
const LAND_LOW: Rgb = [0xdc, 0xe3, 0xcf];
const LAND: Rgb = [0xe8, 0xeb, 0xde];
const LAND_HIGH: Rgb = [0xf4, 0xf5, 0xf0];
const CONTOUR: Rgb = [0xaf, 0xbe, 0xa6];
const CONTOUR_INDEX: Rgb = [0x8f, 0xa3, 0x86];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/**
 * Tinted relief with 100 m contours, index contours every 500 m. Uses the Land and Contour roles of docs/design.md.
 * `revision` 1 draws the contours a shade darker, standing in for a newer map edition with different bytes.
 */
export function renderMapTile(z: number, x: number, y: number, revision: 0 | 1 = 0): Uint8Array {
  const side = TILE_SIZE + 1;
  const heights = sampleTile(z, x, y);
  const rgb = new Uint8Array(TILE_SIZE * TILE_SIZE * 3);
  for (let row = 0; row < TILE_SIZE; row += 1) {
    for (let col = 0; col < TILE_SIZE; col += 1) {
      const here = heights[row * side + col]!;
      const right = heights[row * side + col + 1]!;
      const below = heights[(row + 1) * side + col]!;
      let color = here < 2200 ? mix(LAND_LOW, LAND, (here - 1400) / 800) : mix(LAND, LAND_HIGH, (here - 2200) / 800);
      const crosses = (step: number) =>
        Math.floor(here / step) !== Math.floor(right / step) || Math.floor(here / step) !== Math.floor(below / step);
      if (crosses(500)) color = CONTOUR_INDEX;
      else if (z >= 13 && crosses(100)) color = revision === 0 ? CONTOUR : mix(CONTOUR, CONTOUR_INDEX, 0.35);
      rgb.set(color.map(Math.round), (row * TILE_SIZE + col) * 3);
    }
  }
  return encodePng(TILE_SIZE, TILE_SIZE, rgb);
}

/** Terrarium encoding: height = R × 256 + G + B / 256 − 32768. */
export function renderDemTile(z: number, x: number, y: number): Uint8Array {
  const side = TILE_SIZE + 1;
  const heights = sampleTile(z, x, y);
  const rgb = new Uint8Array(TILE_SIZE * TILE_SIZE * 3);
  for (let row = 0; row < TILE_SIZE; row += 1) {
    for (let col = 0; col < TILE_SIZE; col += 1) {
      const value = heights[row * side + col]! + 32768;
      const whole = Math.floor(value);
      rgb.set([whole >> 8, whole & 0xff, Math.floor((value - whole) * 256)], (row * TILE_SIZE + col) * 3);
    }
  }
  return encodePng(TILE_SIZE, TILE_SIZE, rgb);
}
