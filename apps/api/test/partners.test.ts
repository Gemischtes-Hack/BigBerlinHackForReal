import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partnerChecker, type PartnerDeps } from '../src/partners/status.ts';
import { tourContext, withoutSafetyClaims } from '../src/companion/online.ts';
import { buildApp } from '../src/app.ts';

const KEYS = {
  GEMINI_API_KEY: 'gemini-secret-1', GRADIUM_API_KEY: 'gradium-secret-2', TAVILY_API_KEY: 'tavily-secret-3', GOOGLE_WEATHER_API_KEY: 'weather-secret-4',
  VONAGE_API_KEY: 'vonage-key-5', VONAGE_API_SECRET: 'vonage-secret-6', K_SERVICE: 'wander', K_REVISION: 'wander-00014-abc', DATABASE_URL: 'postgresql://u:pw-secret-7@/db?host=/cloudsql/p:europe-west3:wander-pg',
};

function fakeFetch(calls: string[]) {
  return async (url: string) => {
    calls.push(url);
    const reply = (status: number, body: unknown = {}) => ({
      status, ok: status >= 200 && status < 300,
      json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      arrayBuffer: async () => new TextEncoder().encode(typeof body === 'string' ? body : '').buffer,
    });
    if (url.includes('.gguf')) return reply(206, 'GGUF');
    if (url.includes('gradium')) return reply(422);
    if (url.includes('generativelanguage')) return reply(200, { name: 'models/gemini-3.8-flash' });
    if (url.includes('weather.googleapis')) return reply(200, { forecastHours: [{ temperature: { degrees: 7.4 } }] });
    if (url.includes('metadata.google.internal')) return reply(200, 'projects/123/regions/europe-west3');
    if (url.includes('tavily')) return reply(200, { key: { usage: 1 } });
    if (url.includes('nexmo')) return reply(200, { value: 10 });
    return reply(404);
  };
}

const deps = (overrides: Partial<PartnerDeps> = {}, calls: string[] = []): PartnerDeps => ({
  fetch: fakeFetch(calls) as PartnerDeps['fetch'], now: () => 1_000_000, env: { ...KEYS }, smsMode: 'dry-run', probeDatabase: async () => true, ...overrides,
});

test('every partner is reported, without any key in the answer', async () => {
  const result = await partnerChecker(deps())();
  const byId = Object.fromEntries(result.partners.map((p) => [p.id, p]));
  assert.deepEqual(Object.keys(byId).sort(), ['distil', 'gemini', 'google-cloud', 'google-weather', 'gradium', 'tavily', 'vonage']);
  for (const id of ['distil', 'gemini', 'google-cloud', 'google-weather', 'gradium', 'tavily']) assert.equal(byId[id]!.state, 'ok', id);
  assert.equal(byId['vonage']!.state, 'test-mode');
  assert.match(byId['google-cloud']!.detail, /Cloud Run wander in europe-west3, revision wander-00014-abc · Cloud SQL \(PostgreSQL\) connected/);
  assert.match(byId['google-weather']!.detail, /7 °C/);
  const text = JSON.stringify(result);
  for (const secret of Object.values(KEYS).filter((value) => value.includes('secret'))) assert.ok(!text.includes(secret), secret);
});

test('checks are cached for 60 s and the weather call longer', async () => {
  const calls: string[] = [];
  let now = 0;
  const check = partnerChecker(deps({ now: () => now }, calls));
  await check();
  const first = calls.length;
  await Promise.all([check(), check()]);
  assert.equal(calls.length, first, 'cached');
  now += 61_000;
  await check();
  assert.ok(calls.length > first);
  assert.equal(calls.filter((url) => url.includes('weather.googleapis')).length, 1, 'weather still cached');
});

test('missing keys read as not configured, rejected keys as errors, live SMS checks Vonage', async () => {
  const off = await partnerChecker(deps({ env: {}, probeDatabase: undefined }))();
  const state = Object.fromEntries(off.partners.map((p) => [p.id, p.state]));
  assert.deepEqual(state, { distil: 'ok', gradium: 'off', gemini: 'off', 'google-weather': 'off', 'google-cloud': 'off', tavily: 'off', vonage: 'test-mode' });
  const rejecting = async (url: string) => ({ status: url.includes('.gguf') ? 403 : 401, ok: false, json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) });
  const bad = await partnerChecker(deps({ fetch: rejecting as PartnerDeps['fetch'], smsMode: 'live' }))();
  for (const partner of bad.partners.filter((p) => p.id !== 'google-cloud')) assert.equal(partner.state, 'error', partner.id);
  assert.match(bad.partners.find((p) => p.id === 'vonage')!.detail, /SMS live, but keys configured, rejected by Vonage/);
  const testMode = (await partnerChecker(deps())()).partners.find((p) => p.id === 'vonage')!;
  assert.equal(testMode.state, 'test-mode');
  assert.match(testMode.detail, /keys configured and accepted/);
});

test('the status route is public', async () => {
  const app = buildApp();
  const response = await app.inject({ url: '/api/partners/status' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().partners.length, 7);
});

test('online assist: geometry stays out of the prompt, safety claims are dropped', () => {
  const context = tourContext({ title: 'Kesch', stages: [{ name: 'Day 1', geometry: { coordinates: [[9, 46]] }, track: [[1, 2, 3]] }], huts: ['Kesch'] });
  assert.equal(context, '{"title":"Kesch","stages":[{"name":"Day 1"}],"huts":["Kesch"]}');
  const cleaned = withoutSafetyClaims('The hut is 2 km away. It is safe to cross the glacier now.', 'en');
  assert.match(cleaned, /^The hut is 2 km away\. Wander cannot judge/);
  assert.doesNotMatch(cleaned, /safe to/);
});

test('online assist never sends an emergency online', async () => {
  const app = buildApp();
  const response = await app.inject({ method: 'POST', url: '/api/companion/ask-online', payload: { question: 'my friend fell and is bleeding, help', lang: 'en' } });
  assert.deepEqual(response.json(), { emergency: true });
});
