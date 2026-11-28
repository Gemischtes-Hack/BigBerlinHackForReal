import { inflateSync } from 'node:zlib';

/** Decoded 8-bit image: `channels` bytes per pixel, row by row. */
export interface DecodedImage {
  width: number;
  height: number;
  channels: number;
  data: Uint8Array;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Minimal PNG reader for elevation tiles: 8-bit grey, RGB or RGBA, not
 * interlaced, no palette. Throws on anything else so a strange tile is
 * reported as missing rather than read as heights.
 */
export function decodePng(bytes: Uint8Array): DecodedImage {
  if (bytes.length < 33 || SIGNATURE.some((value, i) => bytes[i] !== value)) throw new Error('Keine PNG-Datei');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      const bitDepth = body[8];
      const colorType = body[9] ?? -1;
      const interlace = body[12];
      channels = CHANNELS[colorType] ?? 0;
      if (bitDepth !== 8 || channels === 0 || interlace !== 0) throw new Error(`PNG-Format nicht unterstützt (Tiefe ${bitDepth}, Typ ${colorType})`);
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (width === 0 || height === 0 || idat.length === 0) throw new Error('PNG ohne Bilddaten');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) throw new Error('PNG unvollständig');
  const out = new Uint8Array(height * stride);
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const src = row * (stride + 1) + 1;
    const dst = row * stride;
    for (let i = 0; i < stride; i += 1) {
      const x = raw[src + i] as number;
      const a = i >= channels ? (out[dst + i - channels] as number) : 0;
      const b = row > 0 ? (out[dst - stride + i] as number) : 0;
      const c = row > 0 && i >= channels ? (out[dst - stride + i - channels] as number) : 0;
      let value: number;
      switch (filter) {
        case 0:
          value = x;
          break;
        case 1:
          value = x + a;
          break;
        case 2:
          value = x + b;
          break;
        case 3:
          value = x + ((a + b) >> 1);
          break;
        case 4:
          value = x + paeth(a, b, c);
          break;
        default:
          throw new Error(`PNG-Filter ${filter} unbekannt`);
      }
      out[dst + i] = value & 0xff;
    }
  }
  return { width, height, channels, data: out };
}
