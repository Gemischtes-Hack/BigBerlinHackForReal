import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '../src/fixtures/index.ts';
import { findStage, haversineM, instantAt, localTime, positionAt, sliceStageLine } from '../src/index.ts';

test('local time follows the zone across daylight saving and midnight', () => {
  assert.deepEqual(localTime('2026-10-10T06:00:00Z', 'Europe/Zurich'), { date: '2026-10-10', time: '08:00' });
  assert.deepEqual(localTime('2026-10-25T06:00:00Z', 'Europe/Zurich'), { date: '2026-10-25', time: '07:00' });
  assert.deepEqual(localTime('2026-10-10T22:30:00Z', 'Europe/Zurich'), { date: '2026-10-11', time: '00:30' });
});

test('a distance maps to one place and one time on the stage', () => {
  const stage = findStage(exampleTour, 'stage-2');
  assert.deepEqual(positionAt(stage, 0), stage.from.position);
  assert.deepEqual(positionAt(stage, stage.distanceM), stage.to.position);
  assert.deepEqual(positionAt(stage, 99_999), stage.to.position);
  assert.equal(instantAt(stage, 0), stage.departureAt);
  assert.equal(instantAt(stage, stage.distanceM), stage.arrivalAt);

  const before = stage.profile[5];
  const after = stage.profile[6];
  assert.ok(before && after);
  const midway = Date.parse(instantAt(stage, (before.distanceM + after.distanceM) / 2));
  assert.ok(Math.abs(midway - (Date.parse(before.at) + Date.parse(after.at)) / 2) <= 1000);
  assert.throws(() => findStage(exampleTour, 'stage-9'), /Unknown stage/);
});

test('a sliced stretch starts and ends at the requested distances', () => {
  const stage = findStage(exampleTour, 'stage-2');
  const line = sliceStageLine(stage, 500, 1000);
  assert.deepEqual(line[0], positionAt(stage, 500));
  assert.deepEqual(line.at(-1), positionAt(stage, 1000));
  let length = 0;
  for (let i = 1; i < line.length; i += 1) length += haversineM(line[i - 1]!, line[i]!);
  assert.ok(Math.abs(length - 500) < 1, `stretch is ${length} m long`);
  assert.deepEqual(sliceStageLine(stage, 0, stage.distanceM), stage.geometry.coordinates);
});
