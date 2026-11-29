import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { sunTimes, trailOf } from '../../src/companion/index.ts';

const round = (km: number): number => Math.round(km * 1000) / 1000;

test('stages join into one walk with kilometres and local minutes', () => {
  const trail = trailOf(exampleTour);
  assert.equal(trail.startName, 'Zermatt');
  assert.equal(trail.endName, 'Schwarzsee');
  assert.equal(trail.date, '2026-10-10');
  assert.ok(Math.abs(trail.totalKm - 6.791) < 1e-9);
  assert.deepEqual(trail.stageStartKm.map(round), [0, 3.003, 4.323]);
  assert.equal(trail.points[0]?.min, 8 * 60);
  assert.equal(Math.round(trail.points[trail.points.length - 1]?.min ?? 0), 12 * 60 + 40);
  for (let i = 1; i < trail.points.length; i += 1) {
    assert.ok((trail.points[i]?.km ?? 0) >= (trail.points[i - 1]?.km ?? 0));
    assert.ok((trail.points[i]?.min ?? 0) >= (trail.points[i - 1]?.min ?? 0));
  }
});

test('hazards and stops are placed on the same kilometres', () => {
  const trail = trailOf(exampleTour);
  assert.deepEqual(
    trail.hazards.map((entry) => [entry.hazard.id, round(entry.fromKm), round(entry.toKm)]),
    [
      ['hazard-icing', 3.503, 4.003],
      ['hazard-exposure', 5.823, 6.223],
    ],
  );
  assert.deepEqual(
    trail.places.map((place) => [place.kind, round(place.km), place.availability]),
    [
      ['wasser', 3.003, 'available'],
      ['einkehr', 6.791, 'unknown'],
    ],
  );
  assert.equal(trail.carried.length, 2);
});

test('sun times on the device are close to the stored ones', () => {
  const sun = sunTimes(46.02, 7.75, '2026-10-10', 'Europe/Zurich');
  assert.ok(sun);
  assert.ok(Math.abs(sun.sunriseMin - (7 * 60 + 39)) <= 5);
  assert.ok(Math.abs(sun.sunsetMin - (18 * 60 + 53)) <= 5);
  assert.equal(sunTimes(78.2, 15.6, '2026-12-21', 'Arctic/Longyearbyen'), null);
});

test('a slower pace stretches walking, keeps breaks and starts the next day at its planned time', async () => {
  const { atPace } = await import('../../src/companion/trail.ts');
  const point = (stageIndex: number, min: number) => ({ km: 0, position: [0, 0, 0] as never, elevationM: 0, min, stageIndex, weather: { evidenceId: 'w', values: null } });
  // stage 0: 480 → 540, 15 min break, stage 1: 555 → 615; night; stage 2 starts the next day at 480 + 1440
  const t = { points: [point(0, 480), point(0, 540), point(1, 555), point(1, 615), point(2, 1920), point(2, 1980)], exits: [{ durationMin: 40 }] } as never;
  const slow = atPace(t, 1.5) as { points: { min: number }[]; exits: { durationMin: number }[] };
  assert.deepEqual(slow.points.map((p) => p.min), [480, 570, 585, 675, 1920, 2010]);
  assert.equal(slow.exits[0]!.durationMin, 60);
  assert.equal(atPace(t, 1), t);
});
