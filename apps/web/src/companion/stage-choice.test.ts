import { describe, expect, it } from 'vitest';
import { chosenStage, defaultStage } from './stage-choice.ts';

const tour = {
  timeZone: 'Europe/Zurich',
  stages: [{ departureAt: '2026-12-05T07:00:00Z' }, { departureAt: '2026-12-06T07:00:00Z' }],
} as Parameters<typeof defaultStage>[0];

describe('stage the field view opens', () => {
  it('keeps the Kesch demo on its deep link and build default', () => {
    expect(chosenStage({ asked: null, demoDefault: '2', saved: null, demo: true })).toBe(1);
    expect(chosenStage({ asked: '3', demoDefault: '2', saved: null, demo: true })).toBe(2);
  });

  it('opens a planned tour on its saved stage, not on the demo default', () => {
    expect(chosenStage({ asked: null, demoDefault: '2', saved: null, demo: false })).toBeNull();
    expect(chosenStage({ asked: null, demoDefault: '2', saved: 1, demo: false })).toBe(0);
    expect(chosenStage({ asked: '2', demoDefault: undefined, saved: 1, demo: false })).toBe(1);
    expect(chosenStage({ asked: 'x', demoDefault: undefined, saved: 2, demo: false })).toBe(1);
  });

  it("falls back to today's stage, else the first", () => {
    expect(defaultStage(tour, '2026-12-06T12:00:00Z')).toBe(1);
    expect(defaultStage(tour, '2026-12-05T23:30:00Z')).toBe(1);
    expect(defaultStage(tour, '2026-11-29T10:00:00Z')).toBe(0);
  });
});
