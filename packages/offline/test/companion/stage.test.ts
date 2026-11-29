import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Tour } from '@wander/contracts';
import { answer, plannedAt, stageView, walkedByDay, type TourExtras } from '../../src/companion/index.ts';

const DAY_MS = 86_400_000;
const shift = (instant: string, days: number): string => new Date(Date.parse(instant) + days * DAY_MS).toISOString();

// The example's stages, one per day: stage n departs n-1 days later.
const trek: Tour = {
  ...exampleTour,
  stages: exampleTour.stages.map((stage, index) => ({
    ...stage,
    departureAt: shift(stage.departureAt, index),
    arrivalAt: shift(stage.arrivalAt, index),
    profile: stage.profile.map((sample) => ({ ...sample, at: shift(sample.at, index) })),
  })),
};

const hut = (stageId: string, distanceM: number) => ({
  id: `hut-${stageId}-${distanceM}`,
  kind: 'hut' as const,
  label: `Hütte ${stageId} ${distanceM}`,
  stageId,
  distanceM,
  offRouteM: 10,
  position: [7.73, 46.0] as [number, number],
  availability: 'unknown' as const,
  detail: null,
  evidenceId: 'ev-route',
});

test('a trek over several days is answered for one stage, with the hut at its end', () => {
  assert.equal(walkedByDay(exampleTour), false);
  assert.equal(walkedByDay(trek), true);
  const second = trek.stages[1]!;
  const extras: TourExtras = { places: [hut(trek.stages[2]!.id, 0), hut(trek.stages[0]!.id, 10)], exits: [] };
  const view = stageView(trek, extras, 1);
  assert.deepEqual(view.tour.stages.map((stage) => stage.id), [second.id]);
  assert.ok(view.tour.hazards.every((hazard) => hazard.stageId === second.id));
  assert.deepEqual(view.extras.places.map((place) => [place.stageId, place.distanceM]), [[second.id, second.distanceM]]);

  const now = plannedAt(trek, 1, 0);
  assert.equal(now, second.departureAt);
  const left = answer({ befehl: 'rest', was: 'strecke' }, view.tour, { now, location: null, lang: 'en' }, view.extras);
  assert.match(left.lines[0] ?? '', new RegExp(`left to ${second.to.name.replace(/[()]/g, '\\$&')}`));
  assert.doesNotMatch(left.lines.join(' '), /after midnight/);
});
