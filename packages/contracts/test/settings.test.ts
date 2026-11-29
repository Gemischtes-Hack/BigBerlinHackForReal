import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeExampleTour } from '../src/fixtures/index.ts';
import { applyTourSettings, parseTour, TourSettingsPatchSchema } from '../src/index.ts';

test('a stored start shift moves departure, arrival and profile times, not hazard windows', () => {
  const tour = completeExampleTour;
  const shifted = applyTourSettings(tour, { departureShiftMin: 60 });
  const hour = 3_600_000;
  tour.stages.forEach((stage, index) => {
    const moved = shifted.stages[index]!;
    assert.equal(Date.parse(moved.departureAt) - Date.parse(stage.departureAt), hour);
    assert.equal(Date.parse(moved.arrivalAt) - Date.parse(stage.arrivalAt), hour);
    assert.equal(Date.parse(moved.profile.at(-1)!.at) - Date.parse(stage.profile.at(-1)!.at), hour);
  });
  assert.deepEqual(shifted.hazards, tour.hazards);
  assert.equal(parseTour(shifted).outcome, parseTour(tour).outcome);
  assert.equal(applyTourSettings(tour, { departureShiftMin: 0 }), tour);
});

test('a settings change needs a known field within the start-check range', () => {
  assert.equal(TourSettingsPatchSchema.safeParse({ departureShiftMin: 90 }).success, true);
  assert.equal(TourSettingsPatchSchema.safeParse({ stage: null }).success, true);
  assert.equal(TourSettingsPatchSchema.safeParse({}).success, false);
  assert.equal(TourSettingsPatchSchema.safeParse({ departureShiftMin: 721 }).success, false);
  assert.equal(TourSettingsPatchSchema.safeParse({ departureShiftMin: 30, title: 'x' }).success, false);
});
