import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTour } from '@wander/contracts';
import { buildAlternative, tourFromAlternative, type Coord } from '../src/index.ts';

/** About 3.3 km east, then north back up, with a climb. */
const coords: Coord[] = [
  [7.7491, 46.0207, 1608],
  [7.7591, 46.0207, 1700],
  [7.7691, 46.0207, 1810],
  [7.7691, 46.0307, 1760],
];
const start = { name: 'Zermatt', lon: 7.7491, lat: 46.0207 };
const places = [{ name: 'Schwarzsee', lon: 7.7691, lat: 46.0306 }];
const alternative = buildAlternative('alt-1', 'Variante A', coords, places, { lengthKm: 3, ascentM: 200, loop: false });
const options = {
  id: 'plan-test-1',
  title: 'Zermatt → Schwarzsee',
  timeZone: 'Europe/Zurich',
  departureAtMs: Date.parse('2026-12-05T07:00:00Z'),
  generatedAtMs: Date.parse('2026-11-28T17:00:00Z'),
  start,
  places,
  router: { id: 'brouter', name: 'BRouter hiking-mountain' },
};

test('a planned alternative becomes a tour the contract accepts', () => {
  const tour = tourFromAlternative(alternative, options);
  const parsed = parseTour(JSON.parse(JSON.stringify(tour)));
  assert.equal(parsed.outcome === 'complete' || parsed.outcome === 'partial', true, JSON.stringify(parsed).slice(0, 600));
  const stage = tour.stages[0]!;
  assert.equal(stage.name, 'Zermatt → Schwarzsee');
  assert.equal(stage.profile[0]!.distanceM, 0);
  assert.equal(stage.profile.at(-1)!.distanceM, stage.distanceM);
  assert.ok(Math.abs(stage.distanceM - alternative.measures.distanceKm * 1000) < 20);
  assert.equal(stage.ascentM, alternative.measures.ascentM);
});

test('times follow the measured walking time and never go backwards', () => {
  const stage = tourFromAlternative(alternative, options).stages[0]!;
  const minutes = (Date.parse(stage.arrivalAt) - Date.parse(stage.departureAt)) / 60_000;
  assert.equal(minutes, alternative.measures.durationMin);
  for (let i = 1; i < stage.profile.length; i += 1) {
    assert.ok(Date.parse(stage.profile[i]!.at) >= Date.parse(stage.profile[i - 1]!.at));
    assert.ok(stage.profile[i]!.distanceM > stage.profile[i - 1]!.distanceM);
  }
});

test('weather is marked as not checked instead of being invented', () => {
  const tour = tourFromAlternative(alternative, options);
  assert.ok(tour.stages[0]!.profile.every((sample) => sample.weather.values === null));
  assert.equal(tour.evidence.find((e) => e.kind === 'weather')?.status, 'not_checked');
  assert.equal(tour.synthetic, false);
});

test('a loop is named after its start', () => {
  const loop = buildAlternative('alt-2', 'Variante B', [...coords, [7.7492, 46.0208, 1610]], [], { lengthKm: 5, ascentM: 200, loop: true });
  assert.equal(tourFromAlternative(loop, options).stages[0]!.name, 'Rundweg ab Zermatt');
});
