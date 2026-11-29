import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { RECORDED_DIR, buildApp } from '../src/app.ts';
import { readGzipJson } from '../src/forecast/inputs.ts';
import type { Fetch } from '../src/providers/open-meteo.ts';
import { ENSEMBLE_MODELS } from '../src/providers/open-meteo.ts';

const RECORDED_AT = Date.parse('2026-11-28T14:22:34Z');
const offline: Fetch = async () => {
  throw new TypeError('fetch failed');
};
/** Serves the recorded bodies as if they were live. */
const replay: Fetch = async (url) => {
  const model = ENSEMBLE_MODELS.find((entry) => url.includes(`models=${entry.id}`));
  const file = model === undefined ? 'slf-bulletin.geojson.gz' : `open-meteo-${model.key}.json.gz`;
  return { ok: true, status: 200, json: async () => readGzipJson(join(RECORDED_DIR, file)) };
};

test('recorded replay: on the bulletin day a level 3 finding above 2400 m withholds the start', async () => {
  const app = buildApp({ fetch: offline });
  const response = await app.inject({ url: '/forecast/example/start?source=recorded&date=2026-11-28&time=08:00' });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.source, 'recorded');
  assert.equal(body.recordedAt, '2026-11-28T14:22:34Z');
  const { verdict } = body;
  assert.equal(verdict.suggested, false);
  assert.ok(verdict.reasons.some((reason: { code: string }) => reason.code === 'avalanche'));
  for (const finding of verdict.avalanche.findings) assert.equal(finding.stageId, 'stage-3');
  assert.ok(verdict.models.every((model: { evidenceId: string }) => model.evidenceId.endsWith('-recorded')));
});

test('auto falls back to the recording when Open-Meteo cannot be reached, and says so', async () => {
  const app = buildApp({ fetch: offline, now: () => RECORDED_AT + 3_600_000 });
  const body = (await app.inject({ url: '/forecast/example/start' })).json();
  assert.equal(body.source, 'recorded');
  assert.match(body.fallbackReason, /nicht erreichbar/);
});

test('live data keeps live evidence ids', async () => {
  const app = buildApp({ fetch: replay, now: () => RECORDED_AT });
  const body = (await app.inject({ url: '/forecast/example/start?source=live' })).json();
  assert.equal(body.source, 'live');
  assert.ok(body.verdict.models.every((model: { evidenceId: string }) => !model.evidenceId.endsWith('-recorded')));
  assert.ok(body.verdict.models.some((model: { outcome: string }) => model.outcome === 'counted'));
});

test('departure shift and pace recompute arrival times', async () => {
  const app = buildApp({ fetch: offline });
  const get = async (query: string) =>
    (await app.inject({ url: `/forecast/example/start?source=recorded&date=2026-11-29&time=09:00${query}` })).json().verdict;
  const normal = await get('');
  const shifted = await get('&departureShiftMin=15');
  const child = await get('&pace=child');
  assert.equal(Date.parse(shifted.departureAt) - Date.parse(normal.departureAt), 15 * 60_000);
  assert.equal(Date.parse(shifted.arrivalAt) - Date.parse(normal.arrivalAt), 15 * 60_000);
  assert.ok(Date.parse(child.arrivalAt) > Date.parse(normal.arrivalAt));
  assert.equal(child.pace, 'child');
});

test('windows over the recorded days are ranked and each day without one says why', async () => {
  const app = buildApp({ fetch: offline });
  const body = (await app.inject({ url: '/forecast/example/windows?source=recorded&days=3' })).json();
  assert.equal(body.days.length, 3);
  assert.ok(body.windows.length > 0);
  body.windows.forEach((window: { rank: number }, index: number) => assert.equal(window.rank, index + 1));
  for (const day of body.days) if (day.windows === 0) assert.ok(typeof day.reason === 'string' && day.reason.length > 0);
});

test('invalid queries are rejected', async () => {
  const app = buildApp({ fetch: offline });
  assert.equal((await app.inject({ url: '/forecast/example/start?pace=fast' })).statusCode, 400);
  assert.equal((await app.inject({ url: '/forecast/example/start?departureShiftMin=7.5' })).statusCode, 400);
  assert.equal((await app.inject({ url: '/forecast/example/windows?days=16' })).statusCode, 400);
});

test('any valid tour can be assessed with live sources; an unreachable provider is reported, not invented', async () => {
  const { exampleTour } = await import('@wander/contracts/fixtures');
  const app = buildApp({ fetch: offline });
  const res = await app.inject({ method: 'POST', url: '/forecast/start', payload: { tour: { ...exampleTour, id: 'plan-x' } } });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.tourId, 'plan-x');
  assert.equal(body.source, 'live');
  assert.equal(body.verdict.suggested, false);
  const bad = await app.inject({ method: 'POST', url: '/forecast/start', payload: { tour: { schema: 'nope' } } });
  assert.equal(bad.statusCode, 422);
});

test('model outage retains an independent snapshot and flags windy snowfall at a mapped winter passage', async () => {
  const { exampleTour } = await import('@wander/contracts/fixtures');
  const { parseTour } = await import('@wander/contracts');
  const { applyVerdict } = await import('@wander/forecast');
  const stage = exampleTour.stages[0]!;
  const from = Date.parse(stage.departureAt);
  const now = from - 24 * 3_600_000;
  const terrain = {
    ...exampleTour.evidence.find(({ status }) => status === 'ok')!,
    id: 'terrain-dem', kind: 'terrain' as const, product: 'computed' as const,
  };
  const hazard = {
    id: 'terrain-test', category: 'steep_trail' as const, severity: 'caution' as const, title: 'Hang 34°', detail: 'Höhenmodell',
    stageId: stage.id, fromM: 0, toM: 50, window: null, evidenceIds: [terrain.id],
  };
  const tour = { ...exampleTour, id: 'plan-winter', synthetic: false, winter: true, hazards: [...exampleTour.hazards, hazard], evidence: [...exampleTour.evidence, terrain] };
  let metRequests = 0;
  const fallbackApp = buildApp({ now: () => now, fetch: async (url, init) => {
    if (!url.startsWith('https://api.met.no/')) return { ok: false, status: 429, json: async () => ({}) };
    metRequests++;
    assert.match(init?.headers?.['User-Agent'] ?? '', /Wander/);
    const timeseries = [{
      time: new Date(from).toISOString(),
      data: { instant: { details: { air_temperature: -5, wind_speed: 14 } }, next_1_hours: { summary: { symbol_code: 'snow' } } },
    }];
    return { ok: true, status: 200, json: async () => ({ properties: { meta: { updated_at: new Date(now).toISOString() }, timeseries } }) };
  } });
  const response = await fallbackApp.inject({ method: 'POST', url: '/forecast/start', payload: { tour } });
  const { verdict } = response.json();
  assert.equal(response.statusCode, 200);
  assert.ok(metRequests > 0);
  assert.equal(verdict.suggested, false);
  assert.match(verdict.hazards.find(({ id }: { id: string }) => id === hazard.id)?.detail, /Triebschnee/);
  assert.ok(verdict.evidence.some((entry: { provider: { id: string } }) => entry.provider.id === 'met-no'));
  const saved = parseTour(applyVerdict(tour, verdict));
  assert.equal(saved.outcome, 'partial');
  assert.equal(saved.tour.weatherSnapshots?.[0]?.temperatureC, -5);
  assert.equal(saved.tour.weatherSnapshots?.[0]?.windType, 'mean');

  const noWeatherApp = buildApp({ now: () => now, fetch: offline });
  const { verdict: withoutWeather } = (await noWeatherApp.inject({ method: 'POST', url: '/forecast/start', payload: { tour } })).json();
  const slope = withoutWeather.hazards.find(({ id }: { id: string }) => id === hazard.id);
  assert.equal(slope.title, 'Steilhang auf Winterroute');
  assert.doesNotMatch(slope.detail, /Triebschnee/);
});
