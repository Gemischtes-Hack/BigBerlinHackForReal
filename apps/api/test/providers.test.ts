import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { RECORDED_DIR, loadExampleTour } from '../src/app.ts';
import { readGzipJson } from '../src/forecast/inputs.ts';
import { ENSEMBLE_MODELS, ProviderError, anchorsFor, ensembleUrl, fetchEnsembles, parseEnsemble } from '../src/providers/open-meteo.ts';
import { parseSlf } from '../src/providers/slf.ts';

const tour = loadExampleTour();
const anchors = anchorsFor(tour);
const ch2 = ENSEMBLE_MODELS.find((model) => model.key === 'ch2')!;
const recorded = (name: string) => readGzipJson(join(RECORDED_DIR, name));
const clone = <T>(value: T): T => structuredClone(value);
const NOW = Date.parse('2026-11-28T14:22:34Z');

test('the request asks for every anchor at its own height, in UTC unix time, with a day of history', () => {
  const url = new URL(ensembleUrl(ch2, anchors));
  assert.equal(url.searchParams.get('models'), 'meteoswiss_icon_ch2_ensemble');
  assert.equal(url.searchParams.get('elevation'), '1608,1867,2053,2583');
  assert.equal(url.searchParams.get('timeformat'), 'unixtime');
  assert.equal(url.searchParams.get('past_days'), '1');
});

for (const model of ENSEMBLE_MODELS) {
  test(`recorded ${model.name} response parses into ${model.runs} runs at ${anchors.length} anchors`, () => {
    const input = parseEnsemble(recorded(`open-meteo-${model.key}.json.gz`), model, tour, anchors, NOW);
    assert.equal(input.evidence.status, 'ok');
    assert.equal(input.evidence.product, 'ensemble');
    assert.equal(input.evidence.model?.id, model.id);
    assert.equal(input.anchors.length, anchors.length);
    for (const anchor of input.anchors) assert.equal(anchor.runs.length, model.runs);
    assert.ok(input.evidence.valid !== null && input.evidence.valid.until !== null);
  });
}

test('a unit other than the expected one is rejected', () => {
  const body = clone(recorded('open-meteo-ch2.json.gz')) as Record<string, any>[];
  body[0]!['hourly_units']['temperature_2m'] = '°F';
  assert.throws(() => parseEnsemble(body, ch2, tour, anchors, NOW), ProviderError);
});

test('a missing run is rejected instead of silently shrinking the ensemble', () => {
  const body = clone(recorded('open-meteo-ch2.json.gz')) as Record<string, any>[];
  delete body[1]!['hourly']['precipitation_member20'];
  assert.throws(() => parseEnsemble(body, ch2, tour, anchors, NOW), /precipitation has 20 runs, expected 21/);
});

test('a response for the wrong number of places is rejected', () => {
  const body = clone(recorded('open-meteo-ch2.json.gz')) as unknown[];
  assert.throws(() => parseEnsemble(body.slice(1), ch2, tour, anchors, NOW), /expected 4 locations/);
});

test('a model without values for the tour is recorded as unsupported region', () => {
  const body = clone(recorded('open-meteo-ch2.json.gz')) as Record<string, any>[];
  for (const location of body) {
    for (const key of Object.keys(location['hourly'])) {
      if (key !== 'time') location['hourly'][key] = location['hourly'][key].map(() => null);
    }
  }
  const input = parseEnsemble(body, ch2, tour, anchors, NOW);
  assert.equal(input.evidence.status, 'unsupported_region');
  assert.match(input.evidence.detail ?? '', /keine vollständigen Werte/);
});

test('the recorded SLF bulletin places the tour in Zermatt with its rating and problem bands', () => {
  const bulletin = parseSlf(recorded('slf-bulletin.geojson.gz'), tour, NOW);
  assert.equal(bulletin.evidence.status, 'ok');
  assert.equal(bulletin.evidence.kind, 'avalanche_bulletin');
  const zermatt = bulletin.entries.find((entry) => entry.regions.some((region) => region.id === 'CH-4222'));
  assert.ok(zermatt !== undefined);
  assert.ok(zermatt.ratings.every((rating) => rating.level >= 1 && rating.level <= 5));
  assert.ok(zermatt.problems.length > 0);
});

test('a bulletin without entries for the tour is unsupported region, malformed input is rejected', () => {
  assert.equal(parseSlf({ type: 'FeatureCollection', features: [] }, tour, NOW).evidence.status, 'unsupported_region');
  assert.throws(() => parseSlf({ nope: true }, tour, NOW), ProviderError);
});

test('forecast requests share one in-flight burst and honor the rate-limit cooldown', async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return new Response('{}', { status: 429, headers: { 'retry-after': '120' } });
  };
  const [a, b] = await Promise.all([fetchEnsembles(tour, { fetch, nowMs: NOW }), fetchEnsembles(tour, { fetch, nowMs: NOW })]);
  assert.ok(calls <= 2);
  assert.ok(a.every(({ input }) => input.evidence.status === 'unavailable' && input.evidence.detail?.includes('429')));
  assert.deepEqual(a, b);
  const after = calls;
  await fetchEnsembles(tour, { fetch, nowMs: NOW + 60_000 });
  assert.equal(calls, after);
  await fetchEnsembles(tour, { fetch, nowMs: NOW + 60_000, departureMs: NOW + 180 * 86_400_000 });
  assert.equal(calls, after);
});

test('a planned tour fetches the global ensemble first and queries only route days plus icing history', async () => {
  const requests: URL[] = [];
  const fetch = async (request: string) => {
    requests.push(new URL(request));
    return new Response(JSON.stringify({ reason: 'Daily API request limit exceeded.' }), { status: 429 });
  };
  const departure = NOW + 7 * 86_400_000;
  const options = { fetch, nowMs: NOW, departureMs: departure, arrivalMs: departure + 86_400_000 };
  const models = await fetchEnsembles(tour, options);
  assert.equal(requests.length, 1);
  const params = requests[0]!.searchParams;
  assert.equal(params.get('models'), 'ecmwf_ifs025_ensemble');
  assert.equal(params.get('start_date'), new Date(departure - 86_400_000).toISOString().slice(0, 10));
  assert.equal(params.get('end_date'), new Date(options.arrivalMs + 3_600_000).toISOString().slice(0, 10));
  assert.equal(params.has('forecast_days'), false);
  assert.match(models.find(({ model }) => model.key === 'ecmwf')?.input.evidence.detail ?? '', /Tageskontingent/);
  await fetchEnsembles(tour, { ...options, nowMs: NOW + 15 * 60_000 });
  assert.equal(requests.length, 1);
});
