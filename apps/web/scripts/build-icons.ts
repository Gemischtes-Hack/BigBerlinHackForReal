/** Draws the placeholder app icon (two ridges on the Land colour) at the sizes iOS and the web manifest ask for. */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { encodePng } from './lib/png.ts';

const LAND = [0xe8, 0xeb, 0xde];
const FAR = [0xaf, 0xbe, 0xa6];
const NEAR = [0x1c, 0x6c, 0x50];

function draw(size: number): Uint8Array {
  const rgb = new Uint8Array(size * size * 3);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const x = col / size;
      const y = row / size;
      const far = 0.3 + 0.75 * Math.abs(x - 0.64);
      const near = 0.44 + 0.8 * Math.abs(x - 0.36);
      const color = y > 0.8 ? LAND : y > near ? NEAR : y > far ? FAR : LAND;
      rgb.set(color, (row * size + col) * 3);
    }
  }
  return encodePng(size, size, rgb);
}

const outDir = resolve('public/icons');
await mkdir(outDir, { recursive: true });
for (const size of [180, 192, 512]) await writeFile(`${outDir}/icon-${size}.png`, draw(size));
