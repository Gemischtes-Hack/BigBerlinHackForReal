/**
 * Draws the app icon (the header logo's ridge, lit from the left, on the brand green) at the
 * sizes iOS, the web manifest and browser tabs ask for, the SVG version of the same mark, and the
 * dark iPhone launch screens with the icon in the middle.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { encodePng } from './lib/png.ts';

type Rgb = readonly [number, number, number];
type Point = readonly [number, number];

/** Brand green (accent #1E6B50) as a soft top-to-bottom gradient. */
const GREEN_TOP: Rgb = [0x26, 0x83, 0x61];
const GREEN_BOTTOM: Rgb = [0x17, 0x57, 0x41];
const RIDGE: Rgb = [0xfa, 0xfb, 0xf6];
/** Shadow side of each peak: a light sage, so the ridge reads as a mountain, not a photo glyph. */
const SHADE: Rgb = [0xc9, 0xdf, 0xd2];
/** Dark inspector token: launch screens match the app's first paint. */
const NIGHT: Rgb = [0x17, 0x22, 0x1e];

/** The header logo's ridge "M6 23l7-11 4 6 3-4 6 9z" in its 32-unit box. */
const GLYPH: Point[] = [[6, 23], [13, 12], [17, 18], [20, 14], [26, 23]];
const GLYPH_LEFT = 6;
const GLYPH_WIDTH = 20;
const GLYPH_BASE = 23;
/** Shadow faces in the same box: right of each summit, inside the ridge. */
const SHADOWS: Point[][] = [
  [[13, 12], [17, 18], [16.2, 23], [14.6, 23]],
  [[20, 14], [26, 23], [21.6, 23]],
];
/** Corner rounding of the ridge in glyph units. */
const ROUND = 0.75;

interface Mark {
  /** Ridge width as a share of the tile. */
  width: number;
  /** Ridge base line as a share of the tile height. */
  base: number;
  shadows: boolean;
}

const APP: Mark = { width: 0.68, base: 0.725, shadows: true };
/** Maskable: everything stays inside the central safe circle (80 % of the size). */
const MASKABLE: Mark = { width: 0.54, base: 0.68, shadows: true };
const TAB: Mark = { width: 0.82, base: 0.79, shadows: false };

/** Tile coordinates (0–1) of a glyph-box point for one mark. */
function place(mark: Mark, [x, y]: Point): Point {
  const k = mark.width / GLYPH_WIDTH;
  return [0.5 + (x - GLYPH_LEFT - GLYPH_WIDTH / 2) * k, mark.base + (y - GLYPH_BASE) * k];
}

/** The ridge moved inwards by `r` along every edge, so growing it by `r` again rounds the corners. */
function inset(points: Point[], r: number): Point[] {
  const n = points.length;
  const lines = points.map((p, i) => {
    const q = points[(i + 1) % n]!;
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy);
    const nx = -dy / len;
    const ny = dx / len;
    return { p: [p[0] + nx * r, p[1] + ny * r] as Point, d: [dx, dy] as Point };
  });
  return lines.map((line, i) => {
    const prev = lines[(i - 1 + n) % n]!;
    const den = prev.d[0] * line.d[1] - prev.d[1] * line.d[0];
    const t = ((line.p[0] - prev.p[0]) * line.d[1] - (line.p[1] - prev.p[1]) * line.d[0]) / den;
    return [prev.p[0] + prev.d[0] * t, prev.p[1] + prev.d[1] * t] as Point;
  });
}

const CORE = inset(GLYPH, ROUND);

function inside(x: number, y: number, points: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function nearEdge(x: number, y: number, points: Point[], r: number): boolean {
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[j]!;
    const [bx, by] = points[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= r * r) return true;
  }
  return false;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Colour of the icon at tile point (u, v), both 0–1. */
function shade(u: number, v: number, mark: Mark): Rgb {
  const k = mark.width / GLYPH_WIDTH;
  const gx = GLYPH_LEFT + GLYPH_WIDTH / 2 + (u - 0.5) / k;
  const gy = GLYPH_BASE + (v - mark.base) / k;
  if (inside(gx, gy, CORE) || nearEdge(gx, gy, CORE, ROUND)) {
    return mark.shadows && SHADOWS.some((face) => inside(gx, gy, face)) ? SHADE : RIDGE;
  }
  return mix(GREEN_TOP, GREEN_BOTTOM, v);
}

interface Tile {
  /** Left and top edge of the square tile in pixels. */
  x: number;
  y: number;
  size: number;
  /** Corner radius as a share of the size; 0 draws a full-bleed square. */
  radius: number;
  mark: Mark;
}

/** Paints one tile onto a canvas filled with `background`, 5×5 supersampled inside the tile. */
function paint(width: number, height: number, background: Rgb, tile: Tile): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) rgb.set(background, i * 3);
  const x0 = Math.max(0, Math.floor(tile.x));
  const y0 = Math.max(0, Math.floor(tile.y));
  const x1 = Math.min(width, Math.ceil(tile.x + tile.size));
  const y1 = Math.min(height, Math.ceil(tile.y + tile.size));
  const n = 5;
  const r = tile.radius;
  for (let row = y0; row < y1; row += 1) {
    for (let col = x0; col < x1; col += 1) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let sy = 0; sy < n; sy += 1) {
        for (let sx = 0; sx < n; sx += 1) {
          const u = (col + (sx + 0.5) / n - tile.x) / tile.size;
          const v = (row + (sy + 0.5) / n - tile.y) / tile.size;
          let color = background;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
            const cx = Math.min(Math.max(u, r), 1 - r);
            const cy = Math.min(Math.max(v, r), 1 - r);
            if (r === 0 || (u - cx) ** 2 + (v - cy) ** 2 <= r * r) color = shade(u, v, tile.mark);
          }
          red += color[0];
          green += color[1];
          blue += color[2];
        }
      }
      rgb.set([red / (n * n), green / (n * n), blue / (n * n)].map(Math.round), (row * width + col) * 3);
    }
  }
  return encodePng(width, height, rgb);
}

/** Full-bleed square: iOS and Android round the corners themselves. */
function icon(size: number, mark: Mark): Uint8Array {
  return paint(size, size, GREEN_BOTTOM, { x: 0, y: 0, size, radius: 0, mark });
}

const hex = (c: Rgb): string => `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;

/** The same mark as SVG, for browser tabs (rounded tile) and as the vector master (full bleed). */
function svg(mark: Mark, radius: number): string {
  const k = mark.width / GLYPH_WIDTH;
  const ridge = CORE.map((p) => place(mark, p).map((c) => (c * 512).toFixed(1)).join(',')).join(' ');
  const points = (face: Point[]): string => face.map((p) => place(mark, p).map((c) => (c * 512).toFixed(1)).join(',')).join(' ');
  const shadows = mark.shadows
    ? `<g clip-path="url(#m)">${SHADOWS.map((face) => `<polygon points="${points(face)}" fill="${hex(SHADE)}"/>`).join('')}</g>\n`
    : '';
  const stroke = (ROUND * 2 * k * 512).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><clipPath id="m"><polygon points="${points(GLYPH)}"/></clipPath><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hex(GREEN_TOP)}"/><stop offset="1" stop-color="${hex(GREEN_BOTTOM)}"/></linearGradient></defs>
<rect width="512" height="512" rx="${radius * 512}" fill="url(#g)"/>
<polygon points="${ridge}" fill="${hex(RIDGE)}" stroke="${hex(RIDGE)}" stroke-width="${stroke}" stroke-linejoin="round"/>
${shadows}</svg>
`;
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
for (const size of [180, 192, 512]) await writeFile(`${outDir}/icon-${size}.png`, icon(size, APP));
for (const size of [192, 512]) await writeFile(`${outDir}/maskable-${size}.png`, icon(size, MASKABLE));
for (const size of [16, 32]) await writeFile(`${outDir}/favicon-${size}.png`, icon(size, TAB));
await writeFile(`${outDir}/icon.svg`, svg(APP, 0));
await writeFile(`${outDir}/favicon.svg`, svg(TAB, 0.22));
for (const { width, height, ratio } of SPLASH) {
  const w = width * ratio;
  const h = height * ratio;
  const size = Math.round(88 * ratio);
  const splash = paint(w, h, NIGHT, { x: (w - size) / 2, y: h * 0.44 - size / 2, size, radius: 0.225, mark: APP });
  await writeFile(`${outDir}/splash-${w}x${h}.png`, splash);
}
