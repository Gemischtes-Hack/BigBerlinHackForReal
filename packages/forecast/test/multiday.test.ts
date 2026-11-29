import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tour } from '@wander/contracts';
import { assessStart, buildTimeline, checkDaylight } from '../src/index.ts';
import { DAY_END, DAY_START, HOUR, MINUTE, model, tour } from './helpers.ts';

const DAY = 24 * HOUR;
const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString().replace('.000Z', 'Z');

/** The example's first two stages as two hiking days: stage 2 starts the next morning at 08:00 local. */
function twoDays(): Tour {
  const [one, two] = tour.stages as [Tour['stages'][number], Tour['stages'][number]];
  const offset = Date.parse(one.departureAt) + DAY - Date.parse(two.departureAt);
  const nextDay = {
    ...two,
    departureAt: shift(two.departureAt, offset),
    arrivalAt: shift(two.arrivalAt, offset),
    profile: two.profile.map((sample) => ({ ...sample, at: shift(sample.at, offset) })),
  };
  const kept = new Set([one.id, two.id]);
  return { ...tour, stages: [one, nextDay], hazards: tour.hazards.filter((h) => kept.has(h.stageId)), unassessed: [] };
}

test('an overnight stop keeps the next day on its own planned departure, at any pace', () => {
  const multi = twoDays();
  const plannedDay2 = Date.parse(multi.stages[1]!.departureAt);
  for (const pace of ['normal', 'child'] as const) {
    const timeline = buildTimeline(multi, { pace });
    assert.equal(timeline.stages[1]!.departureMs, plannedDay2, pace);
  }
  const shifted = buildTimeline(multi, { departureShiftMin: 30 });
  assert.equal(shifted.stages[1]!.departureMs, plannedDay2 + 30 * MINUTE);
});

test('daylight is checked for each hiking day', () => {
  const multi = twoDays();
  const daylight = checkDaylight(multi, buildTimeline(multi));
  assert.equal(daylight.days.length, 2);
  assert.notEqual(daylight.days[0]!.date, daylight.days[1]!.date);
  assert.equal(daylight.ok, true);
  // Same-day stages stay one day, as before.
  assert.equal(checkDaylight(tour, buildTimeline(tour)).days.length, 1);
});

test('a late arrival on day 1 is reported even though the last day ends early', () => {
  const multi = twoDays();
  const timeline = buildTimeline(multi);
  const day1 = checkDaylight(multi, timeline).days[0]!;
  // Start day 1 so it ends 30 minutes before sunset; day 2 keeps its 08:00 start.
  const walk = day1.arrivalMs - day1.departureMs;
  const departureAt = day1.sunsetMs - 30 * MINUTE - walk;
  const models = [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END + DAY })];
  const verdict = assessStart({ tour: multi, models }, { departureAt });
  assert.equal(verdict.suggested, false);
  assert.ok(verdict.reasons.some((reason) => reason.code === 'daylight_reserve' && reason.text.includes('day 1')), JSON.stringify(verdict.reasons));
  assert.ok(verdict.hazards.some((hazard) => hazard.category === 'darkness' && hazard.stageId === 'stage-1'));
});
