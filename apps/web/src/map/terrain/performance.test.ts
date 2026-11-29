import { describe, expect, it } from 'vitest';
import { tooSlow } from './performance.ts';

describe('frame pacing', () => {
  it('accepts smooth frames and ignores single hitches', () => {
    expect(tooSlow([...Array(40).fill(16), 300, 400])).toBe(false);
  });
  it('flags a window whose median is below 15 fps', () => {
    expect(tooSlow(Array(40).fill(70))).toBe(true);
  });
  it('accepts a phone drawing at 30 fps in low-power mode', () => {
    expect(tooSlow(Array(40).fill(33.4))).toBe(false);
  });
  it('needs enough samples', () => {
    expect(tooSlow([100, 100])).toBe(false);
  });
});
