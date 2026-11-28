import { describe, expect, it } from 'vitest';
import { resample, toPcm16 } from './pcm.ts';

describe('pcm', () => {
  it('downsamples 48 kHz to 24 kHz by half', () => {
    expect(resample(new Float32Array(480), 48_000, 24_000).length).toBe(240);
  });
  it('writes clamped little-endian 16-bit samples', () => {
    const bytes = toPcm16(new Float32Array([1, -1, 2, 0]));
    const view = new DataView(bytes.buffer);
    expect([view.getInt16(0, true), view.getInt16(2, true), view.getInt16(4, true), view.getInt16(6, true)]).toEqual([32767, -32768, 32767, 0]);
  });
});
