import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeExampleTour } from '../src/fixtures/index.ts';
import { TOUR_SCHEMA_VERSION, parseTour, toGeoJson } from '../src/index.ts';
import type { Poi, Tour } from '../src/index.ts';

const hut: Poi = {
  id: 'poi-node-1',
  kind: 'hut',
  name: 'Hörnlihütte',
  position: [7.68, 45.98],
  elevationM: 3260,
  stageId: 'stage-1',
  distanceM: 1200,
  offRouteM: 40,
  evidenceId: 'ev-places',
  sourceRef: 'node/1',
  details: { openingHours: 'Jul-Sep', website: null, seasonal: true },
};

/** The complete example as a 1.1 document with the given places. */
const withPois = (pois: Poi[]): Tour => ({ ...structuredClone(completeExampleTour), schemaVersion: TOUR_SCHEMA_VERSION, pois });

const issuesOf = (input: unknown): string[] => {
  const result = parseTour(input);
  assert.equal(result.outcome, 'invalid');
  return result.outcome === 'invalid' ? result.issues.map((issue) => `${issue.path}: ${issue.message}`) : [];
};

test('the reader is at 1.1.0 and still reads 1.0 documents without places', () => {
  assert.equal(TOUR_SCHEMA_VERSION, '1.1.0');
  assert.equal(completeExampleTour.schemaVersion, '1.0.0');
  assert.equal(completeExampleTour.pois, undefined);
  const result = parseTour(completeExampleTour);
  assert.equal(result.outcome, 'complete');
  assert.deepEqual(result.outcome === 'complete' && result.notices, []);
});

test('a 1.1 tour keeps its places through parsing', () => {
  const result = parseTour(JSON.parse(JSON.stringify(withPois([hut]))));
  assert.equal(result.outcome, 'complete');
  assert.deepEqual(result.outcome === 'complete' && result.tour.pois, [hut]);
});

test('a later 1.x minor is read with a notice and unknown place fields are dropped', () => {
  const later = { ...withPois([{ ...hut, rating: 5 } as Poi]), schemaVersion: '1.2.0' };
  const result = parseTour(later);
  assert.equal(result.outcome, 'complete');
  if (result.outcome !== 'complete') return;
  assert.deepEqual(
    result.notices.map((notice) => notice.code),
    ['newer_minor'],
  );
  assert.equal('rating' in (result.tour.pois?.[0] ?? {}), false);
});

test('places must point at a known stage, stay within it and cite place evidence', () => {
  assert.deepEqual(issuesOf(withPois([{ ...hut, stageId: 'stage-9' }])), ['pois.0.stageId: Unknown stage "stage-9"']);
  assert.deepEqual(issuesOf(withPois([{ ...hut, distanceM: 99_999 }])), ['pois.0.distanceM: distanceM exceeds the length of stage "stage-1"']);
  const routeEvidence = completeExampleTour.evidence.find((entry) => entry.kind !== 'place');
  assert.ok(routeEvidence);
  assert.deepEqual(issuesOf(withPois([{ ...hut, evidenceId: routeEvidence.id }])), [
    `pois.0.evidenceId: Evidence "${routeEvidence.id}" must be of kind "place"`,
  ]);
  assert.deepEqual(issuesOf(withPois([{ ...hut, evidenceId: 'missing' }])), ['pois.0.evidenceId: Unknown evidence "missing"']);
  assert.deepEqual(issuesOf(withPois([hut, hut])), ['pois.1.id: Duplicate id "poi-node-1"']);
  assert.equal(issuesOf(withPois([{ ...hut, kind: 'castle' as Poi['kind'] }]))[0]?.startsWith('pois.0.kind'), true);
});

test('places become point features of the route overlay', () => {
  const features = toGeoJson(withPois([hut])).features.filter((feature) => feature.properties.feature === 'poi');
  assert.deepEqual(features, [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [7.68, 45.98] },
      properties: { feature: 'poi', poiId: 'poi-node-1', stageId: 'stage-1', kind: 'hut', name: 'Hörnlihütte', distanceM: 1200, elevationM: 3260 },
    },
  ]);
  assert.equal(
    toGeoJson(completeExampleTour).features.some((feature) => feature.properties.feature === 'poi'),
    false,
  );
});
