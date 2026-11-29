/**
 * Draws the app icon from the header logo (the ridge glyph in the dark-mode route green on the
 * dark inspector colour, with room around it) at the sizes iOS and the web manifest ask for,
 * plus the dark iPhone launch screens.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { encodePng } from './lib/png.ts';

type Rgb = readonly [number, number, number];

const GREEN_TOP: Rgb = [0x22, 0x7a, 0x5b];
const GREEN_BOTTOM: Rgb = [0x16, 0x58, 0x41];
const RIDGE: Rgb = [0xfa, 0xfb, 0xf6];
/** Dark-mode route token: the ridge on the home-screen icon. */
const ROUTE_DARK: Rgb = [0x77, 0xd7, 0xae];
/** Dark inspector token: launch screens match the app's first paint. */
const NIGHT: Rgb = [0x17, 0x22, 0x1e];

/** The header logo's path "M6 23l7-11 4 6 3-4 6 9z" in its 32-unit box. */
const GLYPH: [number, number][] = [[6, 23], [13, 12], [17, 18], [20, 14], [26, 23]];
const GLYPH_X = 16;
const GLYPH_Y = 17.5;
const GLYPH_WIDTH = 20;

function inside(x: number, y: number, points: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

interface Tile {
  /** Left and top edge of the square tile in pixels. */
  x: number;
  y: number;
  size: number;
  /** Corner radius as a share of the size; 0 draws a full-bleed square. */
  radius: number;
  /** Glyph width as a share of the tile size. */
  glyph: number;
}

/** Coverage (0–1) of the tile and of the ridge glyph at one sample point. */
function sample(px: number, py: number, tile: Tile): { tile: number; ridge: number; t: number } {
  const u = (px - tile.x) / tile.size;
  const v = (py - tile.y) / tile.size;
  if (u < 0 || u > 1 || v < 0 || v > 1) return { tile: 0, ridge: 0, t: 0 };
  const r = tile.radius;
  if (r > 0) {
    const cx = Math.min(Math.max(u, r), 1 - r);
    const cy = Math.min(Math.max(v, r), 1 - r);
    if ((u - cx) ** 2 + (v - cy) ** 2 > r * r) return { tile: 0, ridge: 0, t: 0 };
  }
  const scale = GLYPH_WIDTH / tile.glyph;
  const gx = GLYPH_X + (u - 0.5) * scale;
  const gy = GLYPH_Y + (v - 0.52) * scale;
  return { tile: 1, ridge: inside(gx, gy, GLYPH) ? 1 : 0, t: v };
}

/** Paints one tile onto a canvas filled with `background`, 4×4 supersampled inside the tile. */
function paint(width: number, height: number, background: Rgb, tile: Tile): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) rgb.set(background, i * 3);
  const x0 = Math.max(0, Math.floor(tile.x));
  const y0 = Math.max(0, Math.floor(tile.y));
  const x1 = Math.min(width, Math.ceil(tile.x + tile.size));
  const y1 = Math.min(height, Math.ceil(tile.y + tile.size));
  const n = 4;
  for (let row = y0; row < y1; row += 1) {
    for (let col = x0; col < x1; col += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < n; sy += 1) {
        for (let sx = 0; sx < n; sx += 1) {
          const s = sample(col + (sx + 0.5) / n, row + (sy + 0.5) / n, tile);
          const color = s.tile === 0 ? background : s.ridge ? RIDGE : mix(GREEN_TOP, GREEN_BOTTOM, s.t);
          r += color[0];
          g += color[1];
          b += color[2];
        }
      }
      rgb.set([r / (n * n), g / (n * n), b / (n * n)].map(Math.round), (row * width + col) * 3);
    }
  }
  return encodePng(width, height, rgb);
}

/**
 * Full-bleed dark square (iOS and Android round the corners themselves) with the ridge in the
 * route green, well inside the edge.
 */
function icon(size: number, glyph: number): Uint8Array {
  const rgb = new Uint8Array(size * size * 3);
  const n = 4;
  const scale = GLYPH_WIDTH / glyph;
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      let hits = 0;
      for (let sy = 0; sy < n; sy += 1) {
        for (let sx = 0; sx < n; sx += 1) {
          const u = (col + (sx + 0.5) / n) / size;
          const v = (row + (sy + 0.5) / n) / size;
          if (inside(GLYPH_X + (u - 0.5) * scale, GLYPH_Y + (v - 0.52) * scale, GLYPH)) hits += 1;
        }
      }
      rgb.set(mix(NIGHT, ROUTE_DARK, hits / (n * n)).map(Math.round), (row * size + col) * 3);
    }
  }
  return encodePng(size, size, rgb);
}

/** Portrait launch screens by CSS size and pixel ratio, for the iPhones in use today. */
export const SPLASH: { width: number; height: number; ratio: number }[] = [
  { width: 440, height: 956, ratio: 3 },
  { width: 430, height: 932, ratio: 3 },
  { width: 428, height: 926, ratio: 3 },
  { width: 402, height: 874, ratio: 3 },
  { width: 393, height: 852, ratio: 3 },
  { width: 390, height: 844, ratio: 3 },
  { width: 375, height: 812, ratio: 3 },
  { width: 414, height: 896, ratio: 2 },
  { width: 375, height: 667, ratio: 2 },
];

const outDir = resolve(import.meta.dirname, '../public/icons');
await mkdir(outDir, { recursive: true });
// The ridge spans about half the icon, so it never meets the rounded corners.
for (const size of [180, 192, 512]) await writeFile(`${outDir}/icon-${size}.png`, icon(size, 0.52));
// Maskable: the glyph stays well inside the central safe circle (80 % of the size).
for (const size of [192, 512]) await writeFile(`${outDir}/maskable-${size}.png`, icon(size, 0.42));
for (const { width, height, ratio } of SPLASH) {
  const w = width * ratio;
  const h = height * ratio;
  const size = Math.round(96 * ratio);
  const splash = paint(w, h, NIGHT, { x: (w - size) / 2, y: h * 0.44 - size / 2, size, radius: 0.225, glyph: 0.62 });
  await writeFile(`${outDir}/splash-${w}x${h}.png`, splash);
}
