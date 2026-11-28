import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeExampleTour, exampleTour, incompatibleExampleTour } from '../src/fixtures/index.ts';
import { TOUR_SCHEMA_VERSION, evidenceStatusAt, parsePackManifest, parseTour } from '../src/index.ts';
import type { Tour } from '../src/index.ts';

/** A valid, complete tour to break in one place per test. */
const draft = (): Tour => structuredClone(completeExampleTour);

function issuesOf(input: unknown): string[] {
  const result = parseTour(input);
  assert.equal(result.outcome, 'invalid');
  return result.outcome === 'invalid' ? result.issues.map((issue) => `${issue.path}: ${issue.message}`) : [];
}

test('complete payload: every source answered for the whole tour', () => {
  const result = parseTour(completeExampleTour);
  assert.equal(result.outcome, 'complete');
  assert.deepEqual(result.outcome === 'complete' && result.gaps, []);
});

test('partial payload: the tour is returned together with what is missing', () => {
  const result = parseTour(exampleTour);
  assert.equal(result.outcome, 'partial');
  if (result.outcome !== 'partial') return;

  assert.deepEqual(result.tour, exampleTour);
  assert.deepEqual(
    result.gaps.map((gap) => [gap.evidenceId, gap.status, gap.extent, gap.label]),
    [
      ['ev-weather-a', 'ok', 'partial', 'teilweise geprüft'],
      ['ev-weather-b', 'unavailable', 'none', 'nicht geprüft'],
    ],
  );
  const [partial, unavailable] = result.gaps;
  assert.deepEqual(partial?.uncovered, [{ stageId: 'stage-3', fromM: 0, toM: 2468 }]);
  assert.equal(unavailable?.model?.id, 'example-model-b');
  assert.equal(unavailable?.detail, 'Die Quelle war beim Abruf nicht erreichbar (Zeitüberschreitung).');
  assert.equal(unavailable?.uncovered.length, 3);
});

test('incompatible payload: a future major version is explained and not read', () => {
  const result = parseTour(incompatibleExampleTour);
  assert.equal(result.outcome, 'incompatible');
  if (result.outcome !== 'incompatible') return;
  assert.equal(result.incompatibility.code, 'newer_major');
  assert.deepEqual(result.incompatibility.found, { schema: 'wander.tour', schemaVersion: '2.0.0' });
  assert.deepEqual(result.incompatibility.supported, { schema: 'wander.tour', schemaVersion: TOUR_SCHEMA_VERSION });
  assert.equal(
    result.incompatibility.explanation,
    'Diese Tour wurde mit Schema-Version 2.0.0 gespeichert. Diese App liest Version 1.x. Bitte die App aktualisieren.',
  );
});

test('incompatible payload: other unreadable versions each get their own code', () => {
  const code = (input: unknown): string => {
    const result = parseTour(input);
    return result.outcome === 'incompatible' ? result.incompatibility.code : result.outcome;
  };
  assert.equal(code({ ...draft(), schemaVersion: '0.9.0' }), 'older_major');
  assert.equal(code({ ...draft(), schemaVersion: 'v1' }), 'malformed_version');
  assert.equal(code({ ...draft(), schemaVersion: 1 }), 'malformed_version');
  assert.equal(code({ ...draft(), schemaVersion: undefined }), 'missing_version');
  assert.equal(code({ ...draft(), schema: 'wander.pack-manifest' }), 'wrong_schema');
  assert.equal(code('not json'), 'not_an_object');
  assert.equal(code(null), 'not_an_object');
  assert.equal(code([draft()]), 'not_an_object');
});

test('a newer minor version is read with a notice', () => {
  const result = parseTour({ ...draft(), schemaVersion: '1.4.0', addedLater: true });
  assert.equal(result.outcome, 'complete');
  if (result.outcome !== 'complete') return;
  assert.deepEqual(
    result.notices.map((notice) => notice.code),
    ['newer_minor'],
  );
  assert.equal('addedLater' in result.tour, false);
});

test('stale, unsupported-region and unchecked sources stay distinguishable', () => {
  const stale = draft();
  const weatherB = stale.evidence.find((entry) => entry.id === 'ev-weather-b');
  assert.ok(weatherB);
  weatherB.status = 'stale';
  const staleResult = parseTour(stale);
  assert.equal(staleResult.outcome, 'partial');
  assert.deepEqual(staleResult.outcome === 'partial' && staleResult.gaps.map((gap) => [gap.status, gap.label]), [
    ['stale', 'veraltet'],
  ]);

  for (const status of ['unsupported_region', 'not_checked'] as const) {
    const tour = draft();
    const index = tour.evidence.findIndex((entry) => entry.id === 'ev-weather-b');
    const source = tour.evidence[index];
    assert.ok(source);
    tour.evidence[index] = {
      ...source,
      status,
      issuedAt: null,
      valid: null,
      coverage: { extent: 'none', intervals: [] },
      detail: 'Quelle deckt die Region nicht ab.',
    };
    const result = parseTour(tour);
    assert.equal(result.outcome, 'partial');
    assert.deepEqual(result.outcome === 'partial' && result.gaps.map((gap) => [gap.status, gap.label, gap.model?.id]), [
      [status, 'nicht geprüft', 'example-model-b'],
    ]);
  }
});

test('evidence saved as ok reads as stale once its valid interval has ended', () => {
  const weather = exampleTour.evidence.find((entry) => entry.id === 'ev-weather-a');
  const terrain = exampleTour.evidence.find((entry) => entry.id === 'ev-terrain');
  const unreachable = exampleTour.evidence.find((entry) => entry.id === 'ev-weather-b');
  assert.ok(weather && terrain && unreachable);
  assert.equal(evidenceStatusAt(weather, '2026-10-10T09:00:00Z'), 'ok');
  assert.equal(evidenceStatusAt(weather, '2026-10-11T00:00:01Z'), 'stale');
  assert.equal(evidenceStatusAt(terrain, '2030-01-01T00:00:00Z'), 'ok');
  assert.equal(evidenceStatusAt(unreachable, '2026-10-10T09:00:00Z'), 'unavailable');
});

test('a missing source must give a reason and cannot claim coverage or times', () => {
  const tour = draft();
  const index = tour.evidence.findIndex((entry) => entry.id === 'ev-weather-b');
  const raw = structuredClone(tour) as unknown as { evidence: Record<string, unknown>[] };
  raw.evidence[index] = { ...raw.evidence[index], status: 'unavailable' };
  const issues = issuesOf(raw);
  assert.ok(issues.some((issue) => issue.startsWith(`evidence.${index}.issuedAt`)), issues.join('\n'));
  assert.ok(issues.some((issue) => issue.startsWith(`evidence.${index}.valid`)), issues.join('\n'));
  assert.ok(issues.some((issue) => issue.startsWith(`evidence.${index}.detail`)), issues.join('\n'));
});

test('references to stages, hazards and evidence must resolve', () => {
  const hazard = draft();
  hazard.hazards[0]!.stageId = 'stage-9';
  assert.deepEqual(issuesOf(hazard), ['hazards.0.stageId: Unknown stage "stage-9"']);

  const kit = draft();
  kit.kit[1]!.stageIds = ['stage-9'];
  kit.kit[1]!.hazardIds = ['hazard-missing'];
  assert.deepEqual(issuesOf(kit), [
    'kit.1.stageIds.0: Unknown stage "stage-9"',
    'kit.1.hazardIds.0: Unknown hazard "hazard-missing"',
  ]);

  const food = draft();
  const stop = food.food[3]!;
  assert.equal(stop.type, 'stop');
  if (stop.type === 'stop') stop.distanceM = 99_999;
  assert.deepEqual(issuesOf(food), ['food.3.distanceM: distanceM exceeds the length of stage "stage-3"']);

  const evidence = draft();
  evidence.hazards[0]!.evidenceIds = ['ev-missing'];
  evidence.daylight[0]!.evidenceId = 'ev-terrain';
  assert.deepEqual(issuesOf(evidence), [
    'hazards.0.evidenceIds.0: Unknown evidence "ev-missing"',
    'daylight.0.evidenceId: Evidence "ev-terrain" must be of kind "daylight"',
  ]);
});

test('intervals must lie inside their stage', () => {
  const tour = draft();
  tour.hazards[0]!.toM = 5000;
  tour.hazards[1]!.fromM = tour.hazards[1]!.toM;
  assert.deepEqual(issuesOf(tour), [
    'hazards.0.toM: toM exceeds the length of stage "stage-2"',
    'hazards.1.fromM: fromM must be less than toM',
  ]);
});

test('weather values and coverage cannot contradict each other', () => {
  const invented = structuredClone(exampleTour);
  invented.stages[2]!.profile[4]!.weather.values = {
    temperatureC: 1,
    windSpeedKmh: 10,
    windGustKmh: null,
    precipitationMmPerH: 0,
    freezingLevelM: null,
  };
  assert.deepEqual(issuesOf(invented), [
    'stages.2.profile.4.weather.values: Evidence "ev-weather-a" does not cover this sample, so it cannot carry values',
  ]);

  const dropped = draft();
  dropped.stages[0]!.profile[2]!.weather.values = null;
  assert.deepEqual(issuesOf(dropped), [
    'stages.0.profile.2.weather.values: Evidence "ev-weather-a" claims coverage here, so values must be present',
  ]);
});

test('times are UTC instants and the zone is an IANA name', () => {
  const offset = draft();
  offset.stages[0]!.departureAt = '2026-10-10T08:00:00+02:00';
  assert.ok(issuesOf(offset).some((issue) => issue.startsWith('stages.0.departureAt')));

  for (const timeZone of ['CET', '+02:00', 'Europe/Zermatt']) {
    assert.ok(
      issuesOf({ ...draft(), timeZone }).some((issue) => issue.startsWith('timeZone')),
      timeZone,
    );
  }
});

test('profile samples must span the stage in order', () => {
  const tour = draft();
  const profile = tour.stages[1]!.profile;
  profile[3]!.distanceM = profile[2]!.distanceM;
  profile[profile.length - 1]!.distanceM = 1310;
  assert.deepEqual(issuesOf(tour), [
    'stages.1.profile.14.distanceM: Last sample must be at the stage distanceM',
    'stages.1.profile.3.distanceM: Samples must be ordered by increasing distance',
  ]);
});

test('pack manifest: incompatible and invalid documents are told apart', () => {
  const future = parsePackManifest({ schema: 'wander.pack-manifest', schemaVersion: '3.1.0' });
  assert.equal(future.outcome, 'incompatible');
  assert.equal(
    future.outcome === 'incompatible' && future.incompatibility.explanation,
    'Dieses Offline-Paket wurde mit Schema-Version 3.1.0 gespeichert. Diese App liest Version 1.x. Bitte die App aktualisieren.',
  );

  const sha256 = 'a'.repeat(64);
  const permission = {
    providerId: 'wander-fixture',
    providerName: 'Wander Beispieldaten',
    attribution: 'Beispiel',
    license: 'Beispiel',
    offlineUse: 'unknown',
    termsUrl: null,
  };
  const broken = parsePackManifest({
    schema: 'wander.pack-manifest',
    schemaVersion: '1.0.0',
    packId: 'pack-1',
    tourId: 'tour-1',
    packVersion: 1,
    createdAt: '2026-10-09T18:10:00Z',
    totalBytes: 10,
    assets: [
      { path: 'tour.json', kind: 'tour', mediaType: 'application/json', required: false, bytes: 4, sha256, permissions: [permission] },
      { path: '../secret', kind: 'other', mediaType: 'text/plain', required: false, bytes: 4, sha256, permissions: [] },
    ],
  });
  assert.equal(broken.outcome, 'invalid');
  assert.deepEqual(broken.outcome === 'invalid' && broken.issues.map((issue) => `${issue.path}: ${issue.message}`), [
    'assets.1.path: Path segments "." and ".." are not allowed',
    'assets.1.permissions: Too small: expected array to have >=1 items',
    'assets: The tour asset must be required',
    'totalBytes: totalBytes is 10, assets add up to 8',
  ]);
});

test('malformed input of any shape is reported, never thrown', () => {
  const replacements = [undefined, null, 'x', 5, [], {}, [null], [{}]];
  const base = JSON.stringify(completeExampleTour);
  let checked = 0;
  const visit = (node: unknown, path: (string | number)[], depth: number): void => {
    if (node === null || typeof node !== 'object' || depth > 4) return;
    const keys = Array.isArray(node) ? [0] : Object.keys(node);
    for (const key of keys) {
      for (const replacement of replacements) {
        const copy = JSON.parse(base) as Record<string | number, unknown>;
        let target = copy;
        for (const step of path) target = target[step] as Record<string | number, unknown>;
        if (replacement === undefined) delete target[key];
        else target[key] = replacement;
        assert.doesNotThrow(() => parseTour(copy), `${[...path, key].join('.')} = ${JSON.stringify(replacement)}`);
        checked += 1;
      }
      visit((node as Record<string | number, unknown>)[key], [...path, key], depth + 1);
    }
  };
  visit(JSON.parse(base), [], 0);
  assert.ok(checked > 500, `only ${checked} mutations were checked`);
});
