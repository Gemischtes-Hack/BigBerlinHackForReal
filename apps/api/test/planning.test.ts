import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { registerPlanningRoutes } from '../src/planning/routes.ts';
import { configFromEnv } from '../src/planning/providers.ts';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const start = [11.75, 47.71];
const hut = [11.77, 47.72];
/** Stub: Gemini and Tavily down, Photon and BRouter answer. */
const fetchStub = async (url: string) => {
  if (url.includes('generativelanguage') || url.includes('tavily')) throw new TypeError('fetch failed');
  if (url.includes('photon')) {
    const q = new URL(url).searchParams.get('q') ?? '';
    return json({ features: [{ geometry: { coordinates: q.includes('Neureut') ? hut : start }, properties: { name: q } }] });
  }
  if (url.includes('brouter')) {
    const idx = Number(new URL(url).searchParams.get('alternativeidx'));
    const via = [hut[0]!, hut[1]! + idx * 0.004];
    return json({ features: [{ geometry: { coordinates: [[...start, 750], [...via, 1200], [hut[0], hut[1], 1250], [...start, 750]] } }] });
  }
  throw new Error(`unexpected ${url}`);
};

test('planning streams progress, falls back to rules without Gemini and marks Tavily unavailable', async () => {
  const app = Fastify();
  registerPlanningRoutes(app, { config: { ...configFromEnv({}), geminiKey: 'x', tavilyKey: 'x' }, fetch: fetchStub as never, now: () => Date.parse('2026-11-28T10:00:00Z') });
  const res = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence: 'Rundweg am Tegernsee, 10 km, zur Neureuthütte' } });
  const lines = res.body.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines[0].type, 'progress');
  const last = lines.at(-1);
  assert.equal(last.type, 'result', JSON.stringify(last));
  const plan = last.plan;
  assert.equal(plan.intentSource, 'regeln');
  assert.equal(plan.intent.date.source, 'angenommen');
  assert.equal(plan.evidence.status, 'unavailable');
  assert.ok(plan.alternatives.length >= 1 && plan.alternatives.length <= 3);
  for (const alt of plan.alternatives) assert.ok(alt.visits.every((v: { matched: boolean }) => v.matched));
});

test('a planned alternative becomes a contract tour in the route time zone, starting 08:00 local', async () => {
  const app = Fastify();
  const withZone = async (url: string) => (url.includes('open-meteo') ? json({ timezone: 'Europe/Berlin' }) : fetchStub(url));
  registerPlanningRoutes(app, { config: configFromEnv({}), fetch: withZone as never, now: () => Date.parse('2026-11-28T10:00:00Z') });
  const res = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence: 'Rundweg am Tegernsee am 2026-12-06, 10 km, zur Neureuthütte' } });
  const plan = res.body.trim().split('\n').map((l) => JSON.parse(l)).at(-1).plan;
  const made = await app.inject({ method: 'POST', url: '/planning/tour', payload: { plan, alternativeId: plan.alternatives[0].id } });
  assert.equal(made.statusCode, 200, made.body);
  const { tour } = made.json();
  const { parseTour } = await import('@wander/contracts');
  assert.notEqual(parseTour(tour).outcome, 'invalid');
  assert.equal(tour.timeZone, 'Europe/Berlin');
  assert.equal(tour.stages[0].departureAt, '2026-12-06T07:00:00Z');
  const missing = await app.inject({ method: 'POST', url: '/planning/tour', payload: { plan, alternativeId: 'alt-9' } });
  assert.equal(missing.statusCode, 422);
});
