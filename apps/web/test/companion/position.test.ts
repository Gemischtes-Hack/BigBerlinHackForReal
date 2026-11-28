import assert from 'node:assert/strict';
import { test } from 'node:test';
import { watchLocation, type LocationReading } from '../../src/companion/index.ts';

type Success = (position: GeolocationPosition) => void;
type Failure = (error: GeolocationPositionError) => void;

function fakeGeo() {
  let success: Success = () => {};
  let failure: Failure = () => {};
  const cleared: number[] = [];
  return {
    cleared,
    fix: (lon: number, lat: number, accuracy: number, timestamp: number) =>
      success({ coords: { longitude: lon, latitude: lat, accuracy }, timestamp } as GeolocationPosition),
    fail: (code: number) => failure({ code } as GeolocationPositionError),
    geo: {
      watchPosition: (onSuccess: Success, onError?: Failure | null) => {
        success = onSuccess;
        failure = onError ?? (() => {});
        return 7;
      },
      clearWatch: (id: number) => void cleared.push(id),
    },
  };
}

test('a fix carries accuracy and time, a later error keeps it, a denial clears it', () => {
  const fake = fakeGeo();
  const readings: LocationReading[] = [];
  const stop = watchLocation((reading) => readings.push(reading), fake.geo);
  fake.fix(7.72635, 46.00118, 8, Date.parse('2026-10-10T07:44:30Z'));
  fake.fail(3);
  fake.fail(1);
  stop();
  assert.deepEqual(readings, [
    { location: null, status: 'pending' },
    { location: { position: [7.72635, 46.00118], accuracyM: 8, measuredAt: '2026-10-10T07:44:30.000Z' } },
    { location: { position: [7.72635, 46.00118], accuracyM: 8, measuredAt: '2026-10-10T07:44:30.000Z' } },
    { location: null, status: 'denied' },
  ]);
  assert.deepEqual(fake.cleared, [7]);
});

test('no geolocation at all reads as unavailable', () => {
  const readings: LocationReading[] = [];
  watchLocation((reading) => readings.push(reading), undefined);
  assert.deepEqual(readings, [{ location: null, status: 'unavailable' }]);
});
