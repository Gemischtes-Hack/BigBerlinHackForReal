import { describe, expect, it } from 'vitest';
import { tooSlow } from './performance.ts';

describe('frame pacing', () => {
  it('accepts smooth frames and ignores single hitches', () => {
    expect(tooSlow([...Array(40).fill(16), 300, 400])).toBe(false);
  });
  it('flags a window whose median is below 20 fps', () => {
    expect(tooSlow(Array(40).fill(70))).toBe(true);
  });
  it('needs enough samples', () => {
    expect(tooSlow([100, 100])).toBe(false);
  });
});
