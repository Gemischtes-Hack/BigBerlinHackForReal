import { describe, expect, it } from 'vitest';
import { bearingBetween, routeBearing } from './camera.ts';

describe('3D camera bearing', () => {
  it('measures bearings clockwise from north', () => {
    expect(bearingBetween([9, 46], [9, 46.1])).toBeCloseTo(0, 5);
    expect(bearingBetween([9, 46], [9.1, 46])).toBeCloseTo(90, 0);
    expect(bearingBetween([9, 46], [9, 45.9])).toBeCloseTo(180, 5);
  });

  it('looks from the start of a stage towards its end', () => {
    expect(routeBearing([[7.75, 46.02], [7.74, 46.0], [7.72, 46.0]])).toBe(-134);
    expect(routeBearing([[9.8, 46.6], [9.85, 46.62], [9.9, 46.6]])).toBe(90);
  });

  it('looks towards the farthest point of a loop', () => {
    const loop: [number, number][] = [[9, 46], [9, 46.05], [9.02, 46.1], [9.01, 46.03], [9, 46]];
    expect(Math.abs(routeBearing(loop) - 7)).toBeLessThanOrEqual(1);
  });

  it('keeps north up without a direction', () => {
    expect(routeBearing([])).toBe(0);
    expect(routeBearing([[9, 46], [9, 46]])).toBe(0);
  });
});
