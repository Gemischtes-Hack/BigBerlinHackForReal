import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';

const feature = (regionID: string, name: string, level: string) => ({
  type: 'Feature',
  geometry: null,
  properties: {
    bulletinID: `b-${regionID}`,
    publicationTime: '2026-11-29T16:00:00Z',
    validTime: { startTime: '2026-11-29T16:00:00Z', endTime: '2026-11-30T16:00:00Z' },
    regions: [{ regionID, name }],
    dangerRatings: [{ mainValue: level, validTimePeriod: 'all_day', customData: { CH: { subdivision: 'minus' } } }],
    avalancheProblems: [
      { problemType: 'wind_slab', dangerRatingValue: level, elevation: { lowerBound: '2400' }, aspects: ['N', 'NE'], comment: 'Triebschnee.' },
    ],
  },
});
const body = {
  type: 'FeatureCollection',
  features: [feature('CH-7123', 'Sur Tasna', 'considerable'), feature('CH-1111', 'Waadtländer Voralpen', 'moderate'), { properties: { regions: [{ regionID: 'CH-5123' }] } }],
};

test('SLF bulletins come back for the asked regions only, with issue and fetch time', async () => {
  let calls = 0;
  const app = buildApp({
    fetch: async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => body };
    },
    now: () => Date.parse('2026-11-29T17:05:00Z'),
  });
  const response = await app.inject({ url: '/regional/slf?regions=CH-7123,CH-5123,nonsense' });
  assert.equal(response.statusCode, 200);
  const json = response.json();
  assert.equal(json.checkedAt, '2026-11-29T17:05:00.000Z');
  assert.match(json.sourceUrl, /slf\.ch/);
  assert.equal(json.bulletins.length, 1);
  const [b] = json.bulletins;
  assert.equal(b.regionName, 'Sur Tasna');
  assert.equal(b.publicationTime, '2026-11-29T16:00:00Z');
  assert.equal(b.dangerRatings[0].mainValue, 'considerable');
  assert.deepEqual(b.problems[0], { type: 'wind_slab', rating: 'considerable', elevation: { lowerBound: '2400' }, aspects: ['N', 'NE'], comment: 'Triebschnee.' });
  await app.inject({ url: '/regional/slf?regions=CH-7123' });
  assert.equal(calls, 1, 'second request within ten minutes reads the cache');
});

test('SLF unreachable or no valid region gives an error, not an empty bulletin', async () => {
  const app = buildApp({ fetch: async () => { throw new Error('offline'); } });
  assert.equal((await app.inject({ url: '/regional/slf?regions=CH-7123' })).statusCode, 502);
  assert.equal((await app.inject({ url: '/regional/slf?regions=x' })).statusCode, 400);
});
