import { describe, expect, it } from 'vitest';
import { decodeTerrarium, metresPerPixel, renderSlope, slopeClass } from './slope.ts';

const encode = (h: number) => {
  const v = h + 32768;
  return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v % 1) * 256), 255];
};

describe('slope classes', () => {
  it('uses 30° and 35° as the class limits', () => {
    expect(slopeClass(29.9)).toBe('moderate');
    expect(slopeClass(30)).toBe('steep');
    expect(slopeClass(34.9)).toBe('steep');
    expect(slopeClass(35)).toBe('very-steep');
  });

  it('decodes terrarium heights', () => {
    const [r, g, b] = encode(1834.5);
    expect(decodeTerrarium(r!, g!, b!)).toBeCloseTo(1834.5, 1);
  });

  it('gets ground resolution near the equator right', () => {
    expect(metresPerPixel(0, 0)).toBeGreaterThan(0);
    expect(metresPerPixel(1, 0)).toBeCloseTo(metresPerPixel(1, 1), 3);
  });

  it('colours a ramp by its gradient', () => {
    const palette = { steep: [1, 1, 1, 255], verySteep: [2, 2, 2, 255] } as const;
    const ramp = (riseM: number) => {
      const px = new Uint8ClampedArray(3 * 3 * 4);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) px.set(encode(1000 + x * riseM), (y * 3 + x) * 4);
      return renderSlope(px, 3, 3, 10, palette);
    };
    // Centre pixel: rise over 10 m run.
    expect(ramp(10 * Math.tan((20 * Math.PI) / 180))[4 * 4 + 3]).toBe(0);
    expect(ramp(10 * Math.tan((32 * Math.PI) / 180))[4 * 4]).toBe(1);
    expect(ramp(10 * Math.tan((40 * Math.PI) / 180))[4 * 4]).toBe(2);
  });
});
