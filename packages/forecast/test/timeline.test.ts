import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PACE_FACTORS, buildTimeline, localClock, timeAt, zonedToUtc } from '../src/index.ts';
import { MINUTE, PLANNED, tour } from './helpers.ts';

test('normal pace reproduces the planned arrival at every profile sample', () => {
  const timeline = buildTimeline(tour);
  const planned = tour.stages.flatMap((stage) => stage.profile.map((sample) => Date.parse(sample.at)));
  assert.deepEqual(
    timeline.points.map((point) => point.atMs),
    planned,
  );
  assert.equal(timeline.departureMs, PLANNED);
});

test('a 15-minute departure shift moves every arrival by 15 minutes', () => {
  const base = buildTimeline(tour);
  const shifted = buildTimeline(tour, { departureShiftMin: 15 });
  base.points.forEach((point, i) => assert.equal(shifted.points[i]!.atMs - point.atMs, 15 * MINUTE));
});

for (const pace of ['leisurely', 'child'] as const) {
  test(`${pace} pace scales walking time by ${PACE_FACTORS[pace]} and keeps stops`, () => {
    const base = buildTimeline(tour);
    const slow = buildTimeline(tour, { pace });
    base.stages.forEach((stage, i) => {
      const other = slow.stages[i]!;
      const walk = stage.arrivalMs - stage.departureMs;
      assert.ok(Math.abs(other.arrivalMs - other.departureMs - walk * PACE_FACTORS[pace]) <= 1);
      const nextBase = base.stages[i + 1];
      const nextSlow = slow.stages[i + 1];
      if (nextBase !== undefined && nextSlow !== undefined) {
        assert.equal(nextSlow.departureMs - other.arrivalMs, nextBase.departureMs - stage.arrivalMs);
      }
    });
    assert.ok(slow.arrivalMs > base.arrivalMs);
  });
}

test('time along a stage interpolates between samples', () => {
  const timeline = buildTimeline(tour);
  const stage = tour.stages[1]!;
  const at = timeAt(timeline, stage.id, 0);
  assert.equal(at, Date.parse(stage.departureAt));
  assert.equal(timeAt(timeline, stage.id, stage.distanceM), Date.parse(stage.arrivalAt));
});

test('local wall-clock starts follow the zone rules on each date, across the October change', () => {
  // Europe/Zurich leaves summer time on 25 October 2026.
  assert.equal(new Date(zonedToUtc('2026-10-24', 4, 0, 'Europe/Zurich')).toISOString(), '2026-10-24T02:00:00.000Z');
  assert.equal(new Date(zonedToUtc('2026-10-25', 4, 0, 'Europe/Zurich')).toISOString(), '2026-10-25T03:00:00.000Z');
  assert.equal(localClock(Date.parse('2026-10-25T03:00:00Z'), 'Europe/Zurich'), '04:00');
});
