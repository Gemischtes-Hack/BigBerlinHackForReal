import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '@wander/contracts';
import { TOUR_SCHEMA_VERSION, parseTour, positionAt } from '@wander/contracts';
import { completeExampleTour } from '@wander/contracts/fixtures';
import {
  LINE_STAGE_ID,
  PLACES_EVIDENCE,
  TERRAIN_DEM_EVIDENCE,
  TERRAIN_OSM_EVIDENCE,
  annotateWith,
  assessTerrain,
  enrichWith,
  heightAt,
  placeDetails,
  placeKind,
  placesAlong,
  projectOntoLine,
  readElevation,
  resampleLine,
  runningLengthsM,
  sacGrade,
  slopeAt,
  slopeDeg,
  terrainSamples,
  terrariumHeight,
  tilesFor,
} from '../src/index.ts';
import type { EnrichmentData, MappedPlace, MappedWay } from '../src/index.ts';

// A straight line east along latitude 46 from 7.700 to 7.720 (≈1.55 km).
const line: Position[] = Array.from({ length: 21 }, (_, i) => [7.7 + i * 0.001, 46]);
const samples = terrainSamples(line);
const lengthM = runningLengthsM(line).at(-1)!;
const lonAt = (m: number) => 7.7 + (m / lengthM) * 0.02;
const way = (ref: string, tags: Record<string, string>, fromM: number, toM: number, offsetDeg = 0): MappedWay => ({
  ref,
  tags,
  line: [
    [lonAt(fromM), 46 + offsetDeg],
    [lonAt(toM), 46 + offsetDeg],
  ],
});
const box = (w: number, e: number): Position[][][] => [[[[w, 45.99], [e, 45.99], [e, 46.01], [w, 46.01], [w, 45.99]]]];

test('SAC grades and the projection onto a line', () => {
  assert.equal(sacGrade('demanding_mountain_hiking'), 3);
  assert.equal(sacGrade('difficult_alpine_hiking'), 6);
  assert.equal(sacGrade(undefined), 0);
  assert.equal(sacGrade('strange'), 0);
  const cum = runningLengthsM(line);
  const projected = projectOntoLine([7.7105, 46.001], line, cum);
  assert.ok(Math.abs(projected.offM - 111) < 2, `off ${projected.offM}`);
  assert.ok(Math.abs(projected.alongM - lengthM * 0.525) < 2);
  assert.ok(Math.abs((resampleLine(line, 25).at(-1)?.alongM ?? 0) - lengthM) < 1e-6);
});

test('a T4 path becomes one exposure hazard, a T3 path a caution, both from map data', () => {
  const findings = assessTerrain(samples, {
    ways: [way('way/1', { highway: 'path', sac_scale: 'demanding_mountain_hiking' }, 100, 400), way('way/2', { highway: 'path', sac_scale: 'alpine_hiking', trail_visibility: 'bad' }, 400, 700)],
    areas: [],
    slopes: null,
    demResolutionM: null,
  });
  assert.equal(findings.length, 1, 'neighbouring grades form one stretch named by its worst point');
  const [finding] = findings;
  assert.equal(finding?.category, 'exposure');
  assert.equal(finding?.severity, 'hazard');
  assert.equal(finding?.title, 'Alpine Route (T4)');
  assert.equal(finding?.source, 'osm');
  assert.match(finding?.detail ?? '', /schlecht erkennbar/);
  assert.ok(finding && finding.fromM >= 75 && finding.fromM <= 125 && finding.toM >= 675 && finding.toM <= 725, JSON.stringify(finding));
});

test('a way more than 20 m to the side is not the way the route follows', () => {
  const findings = assessTerrain(samples, {
    ways: [way('way/1', { highway: 'path', sac_scale: 'alpine_hiking' }, 0, 1500, 0.0004)],
    areas: [],
    slopes: null,
    demResolutionM: null,
  });
  assert.deepEqual(findings, []);
});

test('slope from 30° is a caution, from 35° a hazard, never on a road, short spikes dropped', () => {
  const slopes = samples.map((sample) => (sample.alongM >= 200 && sample.alongM <= 400 ? 32 : sample.alongM >= 400 && sample.alongM <= 500 ? 37 : sample.alongM === 1000 ? 45 : 10));
  const findings = assessTerrain(samples, { ways: [], areas: [], slopes, demResolutionM: 13 });
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.category, 'steep_trail');
  assert.equal(findings[0]?.severity, 'hazard');
  assert.equal(findings[0]?.title, 'Sehr steiles Gelände (bis 37°)');
  assert.equal(findings[0]?.source, 'dem');
  assert.match(findings[0]?.detail ?? '', /Rasterweite etwa 13 m/);

  const onRoad = assessTerrain(samples, { ways: [way('way/9', { highway: 'tertiary' }, 0, lengthM)], areas: [], slopes, demResolutionM: 13 });
  assert.deepEqual(onRoad, []);
});

test('glacier and scree areas under the line are found inside the polygon, not only at its edge', () => {
  const findings = assessTerrain(samples, {
    ways: [],
    areas: [
      { ref: 'relation/5', kind: 'glacier', name: 'Gornergletscher', polygons: box(7.702, 7.708) },
      { ref: 'way/6', kind: 'scree', name: null, polygons: box(7.712, 7.716) },
    ],
    slopes: null,
    demResolutionM: null,
  });
  assert.deepEqual(
    findings.map((f) => [f.category, f.severity, f.title]),
    [
      ['glacier', 'hazard', 'Gletscher (Gornergletscher)'],
      ['scree', 'caution', 'Geröll'],
    ],
  );
});

test('elevation model arithmetic', () => {
  assert.equal(terrariumHeight(128, 0, 0), 0);
  assert.equal(terrariumHeight(140, 11, 128), 3083.5);
  assert.ok(Math.abs(slopeDeg(20, 0, 0, 0, 10) - 45) < 1e-9);
  // A plane rising 1 m per metre to the east, in global pixel coordinates at zoom 13.
  const flat = slopeAt([7.7, 46], 13, 256, () => 1000);
  assert.equal(flat, 0);
  const mPerPx = 13.27;
  const tilted = slopeAt([7.7, 46], 13, 256, (x) => x * mPerPx);
  assert.ok(tilted !== null && Math.abs(tilted - 45) < 1.5, String(tilted));
  assert.equal(heightAt([7.7, 46], 13, 256, () => null), null);
  assert.ok(tilesFor(line, 13, 256).length >= 1);
});

test('places: kinds, radius per kind, details only as stated', () => {
  assert.equal(placeKind({ tourism: 'alpine_hut' }), 'hut');
  assert.equal(placeKind({ amenity: 'parking', access: 'private' }), null);
  assert.equal(placeKind({ natural: 'peak' }), 'peak');
  assert.equal(placeKind({ highway: 'bus_stop' }), 'transport');
  assert.equal(placeKind({ shop: 'shoes' }), null);
  assert.equal(readElevation('3883 m'), 3883);
  assert.equal(readElevation('n/a'), null);
  assert.deepEqual(placeDetails('spring', {}), { drinkable: null });
  assert.deepEqual(placeDetails('water', { amenity: 'drinking_water' }), { drinkable: true });
  assert.deepEqual(placeDetails('hut', { opening_hours: 'Jun-Sep', seasonal: 'summer', 'contact:phone': '+41 1' }), {
    openingHours: 'Jun-Sep',
    phone: '+41 1',
    seasonal: true,
  });
  assert.equal(placeDetails('hut', {}), undefined);

  const near = (ref: string, tags: Record<string, string>, m: number, offDeg: number): MappedPlace => ({ ref, tags, position: [lonAt(m), 46 + offDeg] });
  const pois = placesAlong(
    [{ stageId: 's1', coordinates: line, distanceM: 1600 }],
    [
      near('node/1', { tourism: 'alpine_hut', name: 'Hütte', ele: '2583' }, 800, 0.003), // ≈330 m off: inside 500 m
      near('node/2', { natural: 'peak', name: 'Gipfel' }, 500, 0.003), // ≈330 m off: outside 150 m
      near('node/3', { natural: 'peak', name: 'Kuppe' }, 300, 0.001), // ≈110 m off
      near('node/4', { highway: 'bus_stop', name: 'Dorf' }, 100, 0.0002),
      near('node/5', { highway: 'bus_stop', name: 'Dorf' }, 110, -0.0002), // same stop across the road
      near('node/6', { amenity: 'restaurant', name: 'A' }, 1200, 0.0003),
      near('node/7', { amenity: 'restaurant', name: 'B' }, 1300, 0.0001), // same kilometre, closer: kept instead
      near('node/8', { amenity: 'bench' }, 600, 0),
    ],
    'ev-places',
  );
  assert.deepEqual(
    pois.map((poi) => [poi.id, poi.kind, poi.name]),
    [
      ['poi-node-4', 'transport', 'Dorf'],
      ['poi-node-3', 'peak', 'Kuppe'],
      ['poi-node-1', 'hut', 'Hütte'],
      ['poi-node-7', 'restaurant', 'B'],
    ],
  );
  const hut = pois.find((poi) => poi.kind === 'hut')!;
  assert.equal(hut.elevationM, 2583);
  assert.ok(Math.abs(hut.offRouteM - 333) < 3, String(hut.offRouteM));
  // Distances are on the stage's stated length (1600 m), not the drawn line.
  assert.ok(Math.abs(hut.distanceM - (800 / lengthM) * 1600) < 2, String(hut.distanceM));
});

const tour = completeExampleTour;
const stage1 = tour.stages[0]!;
const slopesFor = (value: (i: number) => number | null) =>
  Object.fromEntries(tour.stages.map((stage) => [stage.id, terrainSamples(stage.geometry.coordinates).map((_s, i) => value(i))]));

test('an enriched tour validates, cites its sources and keeps the lanes others wrote', () => {
  const mid = positionAt(stage1, stage1.distanceM / 2);
  const data: EnrichmentData = {
    checkedAtMs: Date.UTC(2026, 10, 28, 12),
    map: {
      ways: [{ ref: 'way/1', tags: { highway: 'path', sac_scale: 'alpine_hiking' }, line: stage1.geometry.coordinates }],
      areas: [],
      places: [{ ref: 'node/9', tags: { tourism: 'alpine_hut', name: 'Testhütte' }, position: [mid[0] + 0.001, mid[1]] }],
    },
    dem: { slopes: slopesFor(() => 20), resolutionM: 13.3 },
  };
  const enriched = enrichWith(tour, data);
  const parsed = parseTour(JSON.parse(JSON.stringify(enriched)));
  assert.ok(parsed.outcome === 'complete' || parsed.outcome === 'partial', JSON.stringify(parsed).slice(0, 600));
  assert.equal(enriched.schemaVersion, TOUR_SCHEMA_VERSION);
  // The path ends where stage 2 begins; only stage 1 follows it.
  const own = enriched.hazards.filter((hazard) => hazard.id.startsWith('terrain-') && hazard.toM - hazard.fromM > 100);
  assert.equal(own.length, 1);
  assert.equal(own[0]?.stageId, 'stage-1');
  assert.deepEqual(own[0]?.evidenceIds, [TERRAIN_OSM_EVIDENCE]);
  assert.equal(own[0]?.window, null);
  assert.deepEqual(enriched.pois?.map((poi) => [poi.name, poi.stageId, poi.evidenceId]), [['Testhütte', 'stage-1', PLACES_EVIDENCE]]);
  const dem = enriched.evidence.find((entry) => entry.id === TERRAIN_DEM_EVIDENCE);
  assert.equal(dem?.status, 'ok');
  assert.equal(dem?.coverage.extent, 'full');
  assert.deepEqual(enriched.unassessed, tour.unassessed);
  assert.deepEqual(enrichWith(enriched, data), enriched, 'enriching twice changes nothing');
});

test('unreachable sources become "nicht geprüft", never an empty all-clear', () => {
  const enriched = enrichWith(tour, { checkedAtMs: Date.UTC(2026, 10, 28, 12), map: { error: 'HTTP 504' }, dem: { error: 'Zeitüberschreitung' } });
  const parsed = parseTour(JSON.parse(JSON.stringify(enriched)));
  assert.equal(parsed.outcome, 'partial');
  assert.deepEqual(
    enriched.evidence.filter((entry) => entry.id.startsWith('terrain') || entry.id === PLACES_EVIDENCE).map((entry) => [entry.id, entry.status]),
    [
      [TERRAIN_OSM_EVIDENCE, 'unavailable'],
      [PLACES_EVIDENCE, 'unavailable'],
      [TERRAIN_DEM_EVIDENCE, 'unavailable'],
    ],
  );
  const added = enriched.unassessed.slice(tour.unassessed.length);
  assert.equal(added.length, tour.stages.length * 2);
  assert.ok(added.every((entry) => entry.reason.includes('nicht geprüft')));
  assert.deepEqual(enriched.pois, []);
  assert.equal(enriched.hazards.length, tour.hazards.length);
});

test('a stretch without elevation data is reported as partial coverage with its gap', () => {
  const enriched = enrichWith(tour, {
    checkedAtMs: Date.UTC(2026, 10, 28, 12),
    map: { ways: [], areas: [], places: [] },
    dem: { slopes: slopesFor((i) => (i < 20 ? 10 : null)), resolutionM: 13 },
  });
  const parsed = parseTour(JSON.parse(JSON.stringify(enriched)));
  assert.ok(parsed.outcome !== 'invalid' && parsed.outcome !== 'incompatible', JSON.stringify(parsed).slice(0, 600));
  const dem = enriched.evidence.find((entry) => entry.id === TERRAIN_DEM_EVIDENCE);
  assert.equal(dem?.coverage.extent, 'partial');
  const gaps = enriched.unassessed.filter((entry) => entry.evidenceId === TERRAIN_DEM_EVIDENCE);
  assert.equal(gaps.length, tour.stages.length);
  assert.ok(gaps.every((gap) => gap.categories.join() === 'steep_trail'));
});

test('a raw planner line is annotated in metres along the line', () => {
  const slopes = { [LINE_STAGE_ID]: samples.map((sample) => (sample.alongM >= 300 && sample.alongM <= 600 ? 36 : 5)) };
  const annotation = annotateWith(line, { checkedAtMs: 0, map: { ways: [], areas: [], places: [] }, dem: { slopes, resolutionM: 13 } });
  assert.equal(annotation.lengthM, Math.round(lengthM));
  assert.equal(annotation.hazards.length, 1);
  assert.equal(annotation.hazards[0]?.severity, 'hazard');
  assert.ok(Math.abs((annotation.hazards[0]?.fromM ?? 0) - 300) < 15, JSON.stringify(annotation.hazards));
  assert.deepEqual(annotation.unchecked, []);
  assert.deepEqual(annotateWith(line, { checkedAtMs: 0, map: { error: 'x' }, dem: { error: 'y' } }).unchecked.length, 2);
});
