import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderFixtureFiles } from '../scripts/render-fixtures.ts';
import { buildExampleTour, exampleTour } from '../src/fixtures/index.ts';
import {
  TourSchema,
  hazardPassage,
  haversineM,
  localTime,
  nearestSample,
  parsePackManifest,
  parseTour,
  positionAt,
  toGeoJson,
} from '../src/index.ts';

const fixturesDir = join(import.meta.dirname, '..', 'fixtures');
const readFixture = (path: string): Buffer => readFileSync(join(fixturesDir, path));
const local = (instant: string): string => localTime(instant, exampleTour.timeZone).time;
const stageIds = exampleTour.stages.map((stage) => stage.id);

test('the example is built without randomness, clock or network', () => {
  assert.deepEqual(buildExampleTour(), buildExampleTour());
  assert.deepEqual(TourSchema.parse(exampleTour), exampleTour, 'the builder emits no field outside the contract');
});

test('published files are exactly what the builder renders', () => {
  for (const [path, content] of renderFixtureFiles()) {
    assert.equal(readFixture(path).toString('utf8'), content, `${path} is out of date; run npm run fixtures:write`);
  }
});

test('published JSON parses to the documented outcomes', () => {
  const outcome = (path: string): string => parseTour(JSON.parse(readFixture(path).toString('utf8'))).outcome;
  assert.equal(outcome('zermatt-schwarzsee/tour.json'), 'partial');
  assert.equal(outcome('variants/tour.complete.json'), 'complete');
  assert.equal(outcome('variants/tour.incompatible-version.json'), 'incompatible');
});

test('three Swiss stages run from Zermatt to Schwarzsee and join end to end', () => {
  assert.equal(exampleTour.synthetic, true);
  assert.equal(exampleTour.timeZone, 'Europe/Zurich');
  assert.deepEqual(
    exampleTour.stages.map((stage) => stage.name),
    ['Zermatt → Furi', 'Furi → Hermetje', 'Hermetje → Schwarzsee'],
  );
  exampleTour.stages.forEach((stage, index) => {
    const next = exampleTour.stages[index + 1];
    if (next !== undefined) assert.deepEqual(stage.to, next.from);
    assert.deepEqual(stage.geometry.coordinates[0], stage.from.position);
    assert.deepEqual(stage.geometry.coordinates.at(-1), stage.to.position);
    for (const [longitude, latitude] of stage.geometry.coordinates) {
      assert.ok(longitude > 7.7 && longitude < 7.76 && latitude > 45.98 && latitude < 46.03, 'inside the Zermatt valley');
    }
  });
});

test('geometry, profile and timing describe the same stage', () => {
  for (const stage of exampleTour.stages) {
    const line = stage.geometry.coordinates;
    let lineLength = 0;
    for (let i = 1; i < line.length; i += 1) lineLength += haversineM(line[i - 1]!, line[i]!);
    assert.equal(stage.distanceM, Math.round(lineLength), `${stage.id} distance is the length of its line`);

    let ascent = 0;
    let descent = 0;
    stage.profile.forEach((sample, index) => {
      const previous = stage.profile[index - 1];
      if (previous !== undefined) {
        const climb = sample.elevationM - previous.elevationM;
        if (climb > 0) ascent += climb;
        else descent -= climb;
      }
      assert.ok(haversineM(sample.position, positionAt(stage, sample.distanceM)) < 1, 'sample lies on the line');
    });
    assert.equal(stage.ascentM, ascent);
    assert.equal(stage.descentM, descent);
    assert.equal(stage.profile[0]?.elevationM, stage.from.elevationM);
    assert.equal(stage.profile.at(-1)?.elevationM, stage.to.elevationM);
  }
  assert.deepEqual(
    exampleTour.stages.map((stage) => [stage.distanceM, stage.ascentM, local(stage.departureAt), local(stage.arrivalAt)]),
    [
      [3003, 263, '08:00', '09:21'],
      [1320, 190, '09:36', '10:25'],
      [2468, 530, '10:35', '12:40'],
    ],
  );
});

test('hazards, kit and food refer to the same stages as the geometry and profile', () => {
  for (const hazard of exampleTour.hazards) {
    assert.ok(stageIds.includes(hazard.stageId), hazard.id);
    const stage = exampleTour.stages.find((entry) => entry.id === hazard.stageId);
    assert.ok(stage !== undefined && hazard.toM <= stage.distanceM, hazard.id);
  }
  for (const item of exampleTour.kit) {
    assert.ok(item.stageIds.every((id) => stageIds.includes(id)), item.id);
    for (const hazardId of item.hazardIds) {
      const hazard = exampleTour.hazards.find((entry) => entry.id === hazardId);
      assert.ok(hazard !== undefined && item.stageIds.includes(hazard.stageId), `${item.id} is carried where ${hazardId} occurs`);
    }
  }
  for (const entry of exampleTour.food) {
    const referenced = entry.type === 'carry' ? entry.stageIds : [entry.stageId];
    assert.ok(referenced.every((id) => stageIds.includes(id)), entry.id);
  }
  for (const id of stageIds) {
    assert.ok(exampleTour.kit.some((item) => item.stageIds.includes(id)), `${id} has kit`);
    assert.ok(
      exampleTour.food.some((entry) => (entry.type === 'carry' ? entry.stageIds.includes(id) : entry.stageId === id)),
      `${id} has food`,
    );
  }
  assert.deepEqual(
    exampleTour.hazards.map((hazard) => hazard.stageId),
    ['stage-2', 'stage-3'],
  );
});

test('daylight is present and read in the tour zone', () => {
  const [day] = exampleTour.daylight;
  assert.ok(day);
  assert.equal(day.date, '2026-10-10');
  // Hand calculation with the NOAA equations for 46.02° N, 7.75° E gives 05:40 and 16:53 UTC.
  assert.ok(Math.abs(Date.parse(day.sunriseAt) - Date.parse('2026-10-10T05:40:00Z')) <= 2 * 60_000);
  assert.ok(Math.abs(Date.parse(day.sunsetAt) - Date.parse('2026-10-10T16:53:00Z')) <= 2 * 60_000);
  assert.deepEqual([local(day.sunriseAt), local(day.sunsetAt)], ['07:39', '18:53']);
  assert.equal(localTime(day.sunriseAt, exampleTour.timeZone).date, day.date);

  const first = exampleTour.stages[0];
  const last = exampleTour.stages.at(-1);
  assert.ok(first && last);
  assert.ok(Date.parse(first.departureAt) > Date.parse(day.sunriseAt), 'departure is after sunrise');
  const reserveMin = (Date.parse(day.sunsetAt) - Date.parse(last.arrivalAt)) / 60_000;
  assert.equal(Math.round(reserveMin), 373);
});

test('weather is missing on stage 3 and the reason is recorded', () => {
  const [stage1, stage2, stage3] = exampleTour.stages;
  assert.ok(stage1 && stage2 && stage3);
  for (const sample of [...stage1.profile, ...stage2.profile]) assert.notEqual(sample.weather.values, null);
  for (const sample of stage3.profile) {
    assert.equal(sample.weather.values, null);
    assert.equal(sample.weather.evidenceId, 'ev-weather-a');
  }
  const source = exampleTour.evidence.find((entry) => entry.id === 'ev-weather-a');
  assert.equal(source?.detail, 'Für den Abschnitt oberhalb von Hermetje lieferte die Quelle keine Werte.');
  assert.deepEqual(exampleTour.unassessed.map((entry) => [entry.stageId, entry.fromM, entry.toM, entry.evidenceId]), [
    ['stage-3', 0, 2468, 'ev-weather-a'],
  ]);
  assert.ok(exampleTour.unassessed[0]?.categories.includes('lightning'));
  assert.deepEqual(nearestSample(stage2, 640).weather.values, {
    temperatureC: 2.6,
    windSpeedKmh: 10,
    windGustKmh: 17,
    precipitationMmPerH: 0,
    freezingLevelM: 2350,
  });
});

test('every source records provider, model, issue time, valid interval, coverage and status', () => {
  assert.deepEqual(
    exampleTour.evidence.map((entry) => [entry.id, entry.model?.id ?? null, entry.status, entry.coverage.extent, entry.issuedAt]),
    [
      ['ev-route', null, 'ok', 'full', '2026-10-01T00:00:00Z'],
      ['ev-terrain', null, 'ok', 'full', '2026-10-01T00:00:00Z'],
      ['ev-daylight', 'noaa-solar-calculator', 'ok', 'full', '2026-10-09T18:05:00Z'],
      ['ev-weather-a', 'example-model-a', 'ok', 'partial', '2026-10-09T15:00:00Z'],
      ['ev-weather-b', 'example-model-b', 'unavailable', 'none', null],
      ['ev-places', null, 'ok', 'full', '2026-10-01T00:00:00Z'],
    ],
  );
  for (const entry of exampleTour.evidence) {
    assert.ok(entry.provider.name.length > 0 && entry.checkedAt.endsWith('Z'), entry.id);
    assert.equal(entry.valid === null, entry.status === 'unavailable', entry.id);
  }
});

test('the timed hazard applies at the planned departure and clears 15 minutes later', () => {
  const icing = exampleTour.hazards.find((hazard) => hazard.id === 'hazard-icing');
  const exposure = exampleTour.hazards.find((hazard) => hazard.id === 'hazard-exposure');
  assert.ok(icing && exposure);
  assert.equal(local(icing.window?.until ?? ''), '10:00');

  const planned = hazardPassage(exampleTour, icing);
  assert.deepEqual([local(planned.enterAt), local(planned.exitAt), planned.active], ['09:53', '10:06', true]);
  const later = hazardPassage(exampleTour, icing, { departureShiftMin: 15 });
  assert.deepEqual([local(later.enterAt), local(later.exitAt), later.active], ['10:08', '10:21', false]);
  assert.equal(hazardPassage(exampleTour, icing, { departureShiftMin: -15 }).active, true);

  assert.equal(exposure.window, null);
  assert.equal(hazardPassage(exampleTour, exposure, { departureShiftMin: 120 }).active, true, 'terrain hazards never clear');
});

test('the manifest lists each asset with its real size, hash and source permission', () => {
  const result = parsePackManifest(JSON.parse(readFixture('zermatt-schwarzsee/manifest.json').toString('utf8')));
  assert.equal(result.outcome, 'valid');
  if (result.outcome !== 'valid') return;

  const { manifest } = result;
  assert.equal(manifest.tourId, exampleTour.id);
  assert.deepEqual(
    manifest.assets.map((asset) => [asset.path, asset.kind, asset.required]),
    [
      ['tour.json', 'tour', true],
      ['route.geojson', 'route_overlay', true],
    ],
  );
  let total = 0;
  for (const asset of manifest.assets) {
    const bytes = readFixture(`zermatt-schwarzsee/${asset.path}`);
    assert.equal(asset.bytes, bytes.byteLength, asset.path);
    assert.equal(asset.sha256, createHash('sha256').update(bytes).digest('hex'), asset.path);
    assert.deepEqual(asset.permissions.map((permission) => permission.offlineUse), ['permitted'], asset.path);
    total += bytes.byteLength;
  }
  assert.equal(manifest.totalBytes, total);
});

test('the GeoJSON overlay carries the same stage and hazard ids', () => {
  const overlay = JSON.parse(readFixture('zermatt-schwarzsee/route.geojson').toString('utf8'));
  assert.deepEqual(overlay, toGeoJson(exampleTour));
  const properties = toGeoJson(exampleTour).features.map((feature) => feature.properties);
  assert.deepEqual(
    properties.flatMap((entry) => (entry.feature === 'stage' ? [entry.stageId] : [])),
    stageIds,
  );
  assert.deepEqual(
    properties.flatMap((entry) => (entry.feature === 'hazard' ? [`${entry.hazardId}@${entry.stageId}`] : [])),
    ['hazard-icing@stage-2', 'hazard-exposure@stage-3'],
  );
  assert.equal(properties.filter((entry) => entry.feature === 'waypoint').length, 4);
});
