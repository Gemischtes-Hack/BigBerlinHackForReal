import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Poi } from '@wander/contracts';
import { assessStart, buildTimeline, snapshotIndexes } from '../src/index.ts';
import { DAY_END, DAY_START, model, tour } from './helpers.ts';

const pass: Poi = {
  id: 'poi-pass', kind: 'saddle', name: 'Test Pass', position: tour.stages[2]!.profile[12]!.position, elevationM: 2400,
  stageId: 'stage-3', distanceM: tour.stages[2]!.profile[12]!.distanceM, offRouteM: 20, evidenceId: 'ev-places',
};

test('forecast points: stage start and end, every 2 km, and each pass or hut on the route', () => {
  const timeline = buildTimeline(tour);
  const picked = snapshotIndexes(timeline, [pass]);
  for (const stage of timeline.stages) {
    assert.ok(picked.includes(stage.from), `start of ${stage.stageId}`);
    assert.ok(picked.includes(stage.to - 1), `end of ${stage.stageId}`);
  }
  // stage 1 is 3 km long: one point near 2 km
  const near2km = picked.map((i) => timeline.points[i]!).filter((p) => p.stageId === 'stage-1' && Math.abs(p.distanceM - 2000) < 150);
  assert.equal(near2km.length, 1);
  assert.ok(picked.some((i) => timeline.points[i]!.stageId === 'stage-3' && timeline.points[i]!.distanceM === pass.distanceM));
  assert.deepEqual(picked, [...new Set(picked)].sort((a, b) => a - b));
  // far off the route a pass gets no point of its own
  const far = snapshotIndexes(timeline, [{ ...pass, offRouteM: 900 }]);
  assert.ok(far.length < picked.length);
});

test('every model keeps its own values at each point, at the planned passing time', () => {
  const verdict = assessStart({
    tour: { ...tour, pois: [pass] },
    models: [
      model({ id: 'ens', name: 'ECMWF ENS', runs: 10, fromMs: DAY_START, untilMs: DAY_END, values: () => ({ gustKmh: 30 }) }),
      model({ id: 'det', name: 'ICON-CH1', runs: 1, product: 'deterministic', fromMs: DAY_START, untilMs: DAY_END, values: () => ({ gustKmh: 50 }) }),
    ],
  });
  const snapshots = verdict.weatherSnapshots ?? [];
  const timeline = buildTimeline(tour);
  const points = snapshotIndexes(timeline, [pass]).length;
  assert.equal(snapshots.filter((s) => s.evidenceId === 'ens').length, points);
  assert.equal(snapshots.filter((s) => s.evidenceId === 'det').length, points);
  assert.ok(snapshots.filter((s) => s.evidenceId === 'ens').every((s) => s.windKmh === 30 && s.windType === 'gust'));
  assert.ok(snapshots.filter((s) => s.evidenceId === 'det').every((s) => s.windKmh === 50));
  const atPass = snapshots.find((s) => s.evidenceId === 'det' && s.stageId === 'stage-3' && s.distanceM === pass.distanceM);
  const planned = verdict.timeline.find((p) => p.stageId === 'stage-3' && p.distanceM === pass.distanceM);
  assert.equal(atPass?.at, planned?.at);
});

test('a model that does not reach the end keeps the points it covers', () => {
  const short = assessStart({
    tour,
    models: [model({ id: 'ch1', name: 'ICON-CH1', runs: 1, product: 'deterministic', fromMs: DAY_START, untilMs: Date.parse(tour.stages[1]!.arrivalAt) })],
  });
  assert.equal(short.models.find((m) => m.evidenceId === 'ch1')?.outcome, 'not_reaching');
  const kept = (short.weatherSnapshots ?? []).filter((s) => s.evidenceId === 'ch1');
  assert.ok(kept.length > 0);
  assert.ok(kept.every((s) => s.stageId !== 'stage-3'));
});
