import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emergencyInfo } from '../../src/companion/index.ts';

const now = '2026-10-10T08:00:00Z';

test('the call control needs neither tour nor model', () => {
  const info = emergencyInfo({ now, location: null });
  assert.deepEqual(
    info.numbers.map((entry) => [entry.number, entry.href]),
    [
      ['112', 'tel:112'],
      ['1414', 'tel:1414'],
      ['140', 'tel:140'],
    ],
  );
  assert.equal(info.position, null);
});

test('why the position is missing is said, never replaced by a planned one', () => {
  assert.match(emergencyInfo({ now, location: null, locationStatus: 'denied' }).positionNote, /nicht erlaubt/);
  assert.match(emergencyInfo({ now, location: null, locationStatus: 'pending' }).positionNote, /noch gemessen/);
  assert.match(emergencyInfo({ now, location: null }).positionNote, /kein GPS-Fix/);
  assert.match(emergencyInfo({ now, location: null, lang: 'en' }).positionNote, /no GPS fix/);
});

test('a measured position comes with accuracy and age', () => {
  const info = emergencyInfo({
    now,
    location: { position: [7.72635, 46.00118], accuracyM: 12.4, measuredAt: '2026-10-10T07:50:00Z' },
  });
  assert.deepEqual(info.position, { coords: '46.00118, 7.72635', accuracyM: 12, ageMin: 10 });
  assert.equal(info.positionNote, 'Breite, Länge (WGS84), auf etwa 12 m genau, vor 10 min gemessen');
  const unknownAge = emergencyInfo({ now, location: { position: [7.7, 46], accuracyM: null, measuredAt: null } });
  assert.equal(unknownAge.positionNote, 'Breite, Länge (WGS84)');
});

test('the emergency view shows the real fix aged by the real clock, never a demo clock or position', () => {
  const fix = { position: [13.43889, 52.47932] as [number, number], accuracyM: 8, measuredAt: '2026-11-29T08:40:00Z' };
  // demo clock on the planned day, a day after the fix; the answers use no position
  const info = emergencyInfo({ now: '2026-11-30T07:05:00Z', wallClock: '2026-11-29T08:40:30Z', location: null, deviceLocation: fix, lang: 'en' });
  assert.deepEqual(info.position, { coords: '52.47932, 13.43889', accuracyM: 8, ageMin: 1 });
  assert.match(info.positionNote, /just measured/);
  const none = emergencyInfo({ now, location: null, deviceLocation: null, locationStatus: 'pending' });
  assert.equal(none.position, null);
});
