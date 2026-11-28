/**
 * Slope classes computed from terrarium elevation tiles. Thresholds follow
 * the avalanche-terrain convention: 30° marks steep, 35° very steep ground.
 */
export const SLOPE_STEEP_DEG = 30;
export const SLOPE_VERY_STEEP_DEG = 35;

export type SlopeClass = 'moderate' | 'steep' | 'very-steep';

export function slopeClass(degrees: number): SlopeClass {
  if (degrees >= SLOPE_VERY_STEEP_DEG) return 'very-steep';
  if (degrees >= SLOPE_STEEP_DEG) return 'steep';
  return 'moderate';
}

/** Terrarium encoding: height in metres from the red, green and blue bytes. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;

/** Ground metres per pixel at the centre row of a Web Mercator tile. */
export function metresPerPixel(z: number, y: number, tileSize = 256): number {
  const n = Math.PI - (2 * Math.PI * (y + 0.5)) / 2 ** z;
  const lat = Math.atan(Math.sinh(n));
  return (EARTH_CIRCUMFERENCE_M * Math.cos(lat)) / (tileSize * 2 ** z);
}

export type Rgba = readonly [number, number, number, number];

export interface SlopePalette {
  steep: Rgba;
  verySteep: Rgba;
}

/**
 * Turns terrarium RGBA pixels into slope-class RGBA pixels. Moderate ground
 * stays transparent; edges reuse the nearest pixel inside the tile.
 */
export function renderSlope(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  mpp: number,
  palette: SlopePalette,
): Uint8ClampedArray<ArrayBuffer> {
  const heights = new Float32Array(width * height);
  for (let i = 0; i < heights.length; i++) {
    heights[i] = decodeTerrarium(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!);
  }
  const at = (x: number, y: number) =>
    heights[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dzdx = (at(x + 1, y) - at(x - 1, y)) / (2 * mpp);
      const dzdy = (at(x, y + 1) - at(x, y - 1)) / (2 * mpp);
      const degrees = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
      const cls = slopeClass(degrees);
      if (cls === 'moderate') continue;
      const colour = cls === 'very-steep' ? palette.verySteep : palette.steep;
      out.set(colour, (y * width + x) * 4);
    }
  }
  return out;
}
