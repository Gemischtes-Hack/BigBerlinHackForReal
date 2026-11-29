import assert from 'node:assert/strict';
import { test } from 'node:test';
import { positionAt } from '@wander/contracts';
import { completeExampleTour } from '@wander/contracts/fixtures';
import { clearEnrichCaches, enrichTour } from '../src/planning/enrich.ts';
import { peaksNear, peaksQuery } from '../src/planning/peaks.ts';

const tour = completeExampleTour;
const stage = tour.stages[0]!;
const mid = positionAt(stage, stage.distanceM / 2);
const line = stage.geometry.coordinates;
const peaks = {
  elements: [
    { type: 'node', id: 11, lat: mid[1] + 0.02, lon: mid[0], tags: { natural: 'peak', name: 'Near Peak', ele: '3 101,5' } },
    { type: 'node', id: 12, lat: mid[1] + 0.03, lon: mid[0], tags: { natural: 'peak', name: 'Near Peak', ele: '2900' } },
    { type: 'node', id: 13, lat: mid[1] + 0.2, lon: mid[0], tags: { natural: 'peak', name: 'Far Peak', ele: '4000' } },
    { type: 'node', id: 14, lat: mid[1] - 0.01, lon: mid[0], tags: { natural: 'peak', name: 'No Height' } },
    { type: 'node', id: 15, lat: mid[1] - 0.01, lon: mid[0], tags: { natural: 'peak' } },
  ],
};

test('peaksQuery asks named peaks in one padded box', () => {
  const query = peaksQuery([line]);
  assert.match(query, /node\["natural"="peak"\]\["name"\]\(\d+\.\d+,\d+\.\d+,\d+\.\d+,\d+\.\d+\)/);
});

test('peaksNear keeps named peaks within 6 km, highest first, one per name', () => {
  const found = peaksNear(peaks, [line], 'places-osm');
  assert.deepEqual(found.map((peak) => [peak.label, peak.elevationM]), [['Near Peak', 3102], ['No Height', null]]);
  assert.equal(found[0]?.evidenceId, 'places-osm');
  assert.deepEqual(peaksNear({}, [line], 'places-osm'), []);
});

test('enrichTour stores the peaks in view as landmarks beside the contract', async () => {
  clearEnrichCaches();
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (url.includes('interpreter')) {
      const asksPeaks = String(init?.body ?? '').includes(encodeURIComponent('"natural"="peak"]["name"]'));
      return new Response(JSON.stringify(asksPeaks ? peaks : { elements: [] }), { status: 200 });
    }
    throw new TypeError('fetch failed');
  };
  const enriched = (await enrichTour(tour, { fetch: fetch as never, now: () => Date.parse('2026-11-28T12:00:00Z'), timeoutMs: 3000 })) as typeof tour & { landmarks?: { label: string }[] };
  assert.deepEqual(enriched.landmarks?.map((mark) => mark.label), ['Near Peak', 'No Height']);
  assert.ok(enriched.evidence.some((entry) => entry.id === 'places-osm'));
});
