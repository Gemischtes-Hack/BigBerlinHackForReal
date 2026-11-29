import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { applyVerdict } from '@wander/forecast';
import { buildApp } from '../src/app.ts';
import { readGzipJson } from '../src/forecast/inputs.ts';
import { GOOGLE_WEATHER_HOURLY_URL, googleAnchors, googleWeather, parseGoogleWeather } from '../src/providers/google-weather.ts';
import { ProviderError, type Fetch } from '../src/providers/open-meteo.ts';

// Pages in the documented response shape for the example's four waypoints, 30 hours from 03:00 UTC,
// a thunderstorm at the highest waypoint 09–10 UTC. Written from the API reference, not recorded: the
// Maps Platform terms allow caching hourly forecasts for one hour, so real responses are not committed.
const FIXTURE = readGzipJson(new URL('./fixtures/google-weather-hourly.json.gz', import.meta.url).pathname) as Record<string, any>[][];
const NOW = Date.parse('2026-10-10T03:10:00Z');
const tour = { ...exampleTour, id: 'plan-google', synthetic: false };
const anchors = googleAnchors(tour);
const clone = <T>(value: T): T => structuredClone(value);

/** Serves the fixture by latitude and page token; everything else is offline. */
function googleFake(calls: { url: string; key: string | undefined }[] = []): Fetch {
  return async (url, init) => {
    if (!url.startsWith(GOOGLE_WEATHER_HOURLY_URL)) throw new TypeError('fetch failed');
    calls.push({ url, key: init?.headers?.['X-Goog-Api-Key'] });
    const params = new URL(url).searchParams;
    const index = anchors.findIndex((anchor) => anchor.position[1].toFixed(5) === params.get('location.latitude'));
    const page = Number(params.get('pageToken')?.split('-')[2] ?? 0);
    return { ok: true, status: 200, json: async () => clone(FIXTURE[index]![page]) };
  };
}

test('the pages of every waypoint become one deterministic run', () => {
  const input = parseGoogleWeather(FIXTURE, tour, anchors, NOW);
  assert.equal(input.evidence.status, 'ok');
  assert.equal(input.evidence.product, 'deterministic');
  assert.equal(input.evidence.provider.id, 'google-weather');
  assert.equal(input.hoursMs.length, 30);
  assert.equal(input.hoursMs[0], Date.parse('2026-10-10T04:00:00Z'));
  for (const anchor of input.anchors) assert.equal(anchor.runs.length, 1);
  const top = input.anchors[3]!.runs[0]!;
  const nine = input.hoursMs.indexOf(Date.parse('2026-10-10T10:00:00Z'));
  assert.equal(top.weatherCode[nine], 95);
  assert.equal(top.precipitationMm[nine], 2.4);
  assert.equal(top.gustKmh[nine], 55);
  // Temperature at an hour's end is the value of the hour starting there.
  assert.equal(top.temperatureC[nine], FIXTURE[3]![0]!['forecastHours'][7]['temperature']['degrees']);
  assert.equal(top.snowfallCm[nine], null);
});

test('a unit other than the expected one is rejected', () => {
  const pages = clone(FIXTURE);
  pages[0]![0]!['forecastHours'][0]['temperature']['unit'] = 'FAHRENHEIT';
  assert.throws(() => parseGoogleWeather(pages, tour, anchors, NOW), ProviderError);
});

test('without a key nothing is requested and the model stays out', async () => {
  const calls: { url: string; key: string | undefined }[] = [];
  const client = googleWeather(googleFake(calls), { apiKey: () => undefined });
  assert.equal(await client(tour, { nowMs: NOW }), null);
  assert.equal(calls.length, 0);
});

test('the key goes in a header, pages are followed and a repeat within 30 minutes is cached', async () => {
  const calls: { url: string; key: string | undefined }[] = [];
  const client = googleWeather(googleFake(calls), { apiKey: () => 'test-key' });
  const arrivalMs = Date.parse(tour.stages.at(-1)!.arrivalAt);
  const first = await client(tour, { nowMs: NOW, departureMs: Date.parse(tour.stages[0]!.departureAt), arrivalMs });
  assert.equal(first?.input.evidence.status, 'ok');
  assert.equal(calls.length, anchors.length * 2);
  assert.ok(calls.every(({ url, key }) => key === 'test-key' && !url.includes('test-key')));
  assert.ok(calls.some(({ url }) => url.includes('pageToken=page-0-1')));
  assert.equal(new URL(calls[0]!.url).searchParams.get('hours'), '24');
  await client(tour, { nowMs: NOW + 29 * 60_000, arrivalMs });
  assert.equal(calls.length, anchors.length * 2);
});

test('the daily budget and a 429 turn into an unavailable model instead of more requests', async () => {
  const calls: { url: string; key: string | undefined }[] = [];
  const limited = googleWeather(googleFake(calls), { apiKey: () => 'k', dailyLimit: 3 });
  const result = await limited(tour, { nowMs: NOW });
  assert.equal(result?.input.evidence.status, 'unavailable');
  assert.match(result?.input.evidence.detail ?? '', /Daily budget/);
  assert.ok(calls.length <= 3);

  let requests = 0;
  const busy = googleWeather(async () => { requests++; return { ok: false, status: 429, json: async () => ({}) }; }, { apiKey: () => 'k' });
  assert.match((await busy(tour, { nowMs: NOW }))?.input.evidence.detail ?? '', /429/);
  const before = requests;
  assert.match((await busy(tour, { nowMs: NOW + 60_000 }))?.input.evidence.detail ?? '', /paused/);
  assert.equal(requests, before);
});

test('a departure beyond 240 hours is not checked', async () => {
  const client = googleWeather(googleFake(), { apiKey: () => 'k' });
  const result = await client(tour, { nowMs: NOW, departureMs: NOW + 241 * 3_600_000 });
  assert.equal(result?.input.evidence.status, 'not_checked');
});

test('start check: Google is its own row, never counted, its findings and samples keep its evidence', async () => {
  const app = buildApp({ now: () => NOW, fetch: googleFake(), googleWeatherKey: () => 'k' });
  const response = await app.inject({ method: 'POST', url: '/forecast/start', payload: { tour } });
  assert.equal(response.statusCode, 200);
  const { verdict } = response.json();
  const row = verdict.models.find(({ evidenceId }: { evidenceId: string }) => evidenceId === 'ev-google-weather');
  assert.equal(row.outcome, 'deterministic');
  assert.equal(row.runs, 1);
  assert.equal(row.okRuns, null);
  assert.equal(verdict.weakest, null);
  assert.ok(verdict.reasons.some(({ code }: { code: string }) => code === 'no_reaching_ensemble'));
  const lightning = verdict.hazards.find(({ category }: { category: string }) => category === 'lightning');
  assert.deepEqual(lightning?.evidenceIds, ['ev-google-weather']);
  const samples = verdict.weatherSnapshots.filter(({ evidenceId }: { evidenceId: string }) => evidenceId === 'ev-google-weather');
  // one sample per forecast point along the route (stage ends, every 2 km), not one per stage
  assert.ok(samples.length > tour.stages.length);
  for (const stage of tour.stages) assert.ok(samples.some(({ stageId }: { stageId: string }) => stageId === stage.id));
  const saved = parseTour(applyVerdict(tour, verdict));
  assert.ok(saved.outcome === 'complete' || saved.outcome === 'partial');
  assert.ok(saved.tour.evidence.some(({ provider }) => provider.id === 'google-weather'));

  const without = buildApp({ now: () => NOW, fetch: googleFake(), googleWeatherKey: () => undefined });
  const { verdict: plain } = (await without.inject({ method: 'POST', url: '/forecast/start', payload: { tour } })).json();
  assert.ok(!plain.models.some(({ evidenceId }: { evidenceId: string }) => evidenceId === 'ev-google-weather'));
});
