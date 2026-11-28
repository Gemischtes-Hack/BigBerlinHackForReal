import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { parseTour } from '@wander/contracts';
import { measure } from '@wander/planning';
import { buildApp } from '../src/app.ts';
import { registerPlanningRoutes } from '../src/planning/routes.ts';
import { configFromEnv } from '../src/planning/providers.ts';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const NOW = () => Date.parse('2026-11-28T10:00:00Z');
const valley = { name: 'Neustift', lat: 47.11, lon: 11.31 };
const hut = { name: 'Starkenburger Hütte', lat: 47.13, lon: 11.28 };
const village = { name: 'Fulpmes', lat: 47.15, lon: 11.35 };

/** BRouter stub: start, a high point between, end. Elevation makes every day measurable. */
function brouterAnswer(url: string) {
  const pairs = (new URL(url).searchParams.get('lonlats') ?? '').split('|').map((p) => p.split(',').map(Number) as [number, number]);
  const a = pairs[0]!;
  const b = pairs[pairs.length - 1]!;
  const mid = [(a[0] + b[0]) / 2 + 0.01, (a[1] + b[1]) / 2];
  return json({ features: [{ geometry: { coordinates: [[...a, 1000], [...mid, 2200], [...b, 1500]] } }] });
}

const lines = (body: string) => body.trim().split('\n').map((l) => JSON.parse(l));

test('the agent plans two days with Gemini function calling; the app re-measures every day itself', async () => {
  const geminiBodies: { tools?: unknown; contents: { role: string; parts: Record<string, unknown>[] }[] }[] = [];
  let agentTurn = 0;
  const f = async (url: string, init?: RequestInit) => {
    if (url.includes('generativelanguage')) {
      const body = JSON.parse(String(init?.body));
      geminiBodies.push(body);
      if (!body.tools) {
        return json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ region: 'Stubaital', days: 2, groupSize: 4, destinations: [] }) }] } }] });
      }
      agentTurn += 1;
      if (agentTurn === 1) {
        return json({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { functionCall: { id: 'c1', name: 'route_stage', args: { label: 'Tag 1', points: [valley, hut] } }, thoughtSignature: 'sig-1' },
                  { functionCall: { id: 'c2', name: 'find_huts', args: { lat: hut.lat, lon: hut.lon } } },
                ],
              },
            },
          ],
        });
      }
      return json({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  functionCall: {
                    id: 'c3',
                    name: 'submit_plan',
                    args: {
                      itineraries: [
                        {
                          title: 'Über die Starkenburger Hütte',
                          summary: 'Ganz sicher genau 99 km.',
                          stages: [
                            { day: 1, startName: 'Neustift', endName: 'Starkenburger Hütte', waypoints: [valley, hut], overnight: { type: 'hut', name: 'Starkenburger Hütte' } },
                            { day: 2, startName: 'Starkenburger Hütte', endName: 'Fulpmes', waypoints: [hut, village], overnight: { type: 'none', name: '' } },
                          ],
                        },
                      ],
                      warnings: [{ severity: 'caution', title: 'Hütte im Winter geschlossen', text: 'Nur Winterraum; vorher prüfen.' }],
                      assumptions: ['Trittsichere Erwachsene'],
                    },
                  },
                },
              ],
            },
          },
        ],
      });
    }
    if (url.includes('brouter')) return brouterAnswer(url);
    if (url.includes('overpass')) return json({ elements: [{ id: 1, type: 'node', lat: hut.lat, lon: hut.lon, tags: { tourism: 'alpine_hut', name: hut.name, ele: '2237' } }] });
    if (url.includes('tavily')) return json({ results: [{ title: 'Starkenburger Hütte', url: 'https://example.org/hut' }] });
    if (url.includes('open-meteo')) return new Response('{}', { status: 429 });
    throw new Error(`unexpected ${url}`);
  };
  const app = Fastify();
  registerPlanningRoutes(app, { config: { ...configFromEnv({}), geminiKey: 'test', tavilyKey: 'test' }, fetch: f as never, now: NOW });
  const res = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence: '2 Tage Hüttentour im Stubaital zu viert', trip: { startDate: '2026-12-12' } } });
  const events = lines(res.body);
  assert.ok(events.some((e) => e.type === 'progress' && e.step === 'agent' && /Prüfe Route/.test(e.detail)));
  const last = events.at(-1);
  assert.equal(last.type, 'result', JSON.stringify(last));
  const plan = last.plan;
  assert.equal(plan.planner.kind, 'agent');
  assert.equal(plan.planner.geminiCalls, 3);
  assert.deepEqual([plan.intent.days.value, plan.intent.groupSize.value, plan.intent.date.value], [2, 4, '2026-12-12']);
  assert.equal(plan.itineraries.length, 1);
  const it = plan.itineraries[0];
  assert.equal(it.days.length, 2);
  assert.deepEqual(it.days.map((d: { date: string }) => d.date), ['2026-12-12', '2026-12-13']);
  // Numbers come from the routed geometry, never from the model's text.
  assert.equal(it.days[0].stats.distanceKm, measure(it.days[0].coordinates).distanceKm);
  assert.equal(it.days[0].stats.maxElevationM, 2200);
  assert.equal(it.days[0].overnight.type, 'hut');
  assert.equal(plan.warnings[0].title, 'Hütte im Winter geschlossen');
  // The model's thought signature and call id are sent back with the tool result.
  const second = geminiBodies.filter((b) => b.tools).at(1)!;
  assert.equal(second.contents[1]!.parts[0]!['thoughtSignature'], 'sig-1');
  assert.equal((second.contents[2]!.parts[0]!['functionResponse'] as { id: string }).id, 'c1');
  // Day 1 was routed by the agent's check and reused; day 2 once for the measurement.
  assert.equal(plan.planner.routerCalls, 2);

  const made = await app.inject({ method: 'POST', url: '/planning/tour', payload: { plan, itineraryId: it.id } });
  assert.equal(made.statusCode, 200, made.body);
  const { tour, trip } = made.json();
  assert.notEqual(parseTour(tour).outcome, 'invalid');
  assert.deepEqual(trip, { days: 2, groupSize: 4, children: false });
  assert.equal(tour.timeZone, 'Europe/Zurich');
  assert.deepEqual(tour.stages.map((s: { name: string }) => s.name), ['Tag 1: Neustift → Starkenburger Hütte', 'Tag 2: Starkenburger Hütte → Fulpmes']);
  assert.deepEqual(tour.stages.map((s: { departureAt: string }) => s.departureAt), ['2026-12-12T07:00:00Z', '2026-12-13T07:00:00Z']);

  // The multi-day tour goes through the live start check without breaking.
  const api = buildApp({ fetch: async () => { throw new TypeError('fetch failed'); } });
  const verdict = await api.inject({ method: 'POST', url: '/forecast/start', payload: { tour } });
  assert.equal(verdict.statusCode, 200, verdict.body);
  assert.equal(verdict.json().verdict.daylight.days.length, 2);
});

test('without keys a three-day request is planned by rules: one day after the other, nights at OSM huts', async () => {
  let overpassCalls = 0;
  const f = async (url: string) => {
    if (url.includes('generativelanguage') || url.includes('tavily')) throw new TypeError('fetch failed');
    if (url.includes('photon')) return json({ features: [{ geometry: { coordinates: [valley.lon, valley.lat] }, properties: { name: 'Stubaital' } }] });
    if (url.includes('overpass')) {
      overpassCalls += 1;
      return json({ elements: [{ id: overpassCalls, type: 'way', center: { lat: hut.lat + overpassCalls * 0.02, lon: hut.lon }, tags: { tourism: 'alpine_hut', name: `Hütte ${overpassCalls}` } }] });
    }
    if (url.includes('brouter')) return brouterAnswer(url);
    if (url.includes('open-meteo')) return new Response('{}', { status: 429 });
    throw new Error(`unexpected ${url}`);
  };
  const app = Fastify();
  registerPlanningRoutes(app, { config: configFromEnv({}), fetch: f as never, now: NOW });
  const res = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence: '3 Tage Hüttentour im Stubaital zu viert' } });
  const plan = lines(res.body).at(-1).plan;
  assert.equal(plan.planner.kind, 'regeln');
  assert.deepEqual([plan.intent.days.value, plan.intent.groupSize.value], [3, 4]);
  const it = plan.itineraries[0];
  assert.equal(it.days.length, 3);
  assert.deepEqual(it.days.map((d: { overnight: { type: string } }) => d.overnight.type), ['hut', 'hut', 'none']);
  assert.equal(it.days[1].startName, it.days[0].endName);
  assert.deepEqual(it.failedDays, []);
  const made = await app.inject({ method: 'POST', url: '/planning/tour', payload: { plan, itineraryId: it.id } });
  assert.equal(made.statusCode, 200, made.body);
  assert.equal(made.json().tour.stages.length, 3);
  assert.equal(made.json().trip.groupSize, 4);
});

test('form fields win over the sentence; a failed day is flagged and cannot become a tour', async () => {
  let routed = 0;
  const f = async (url: string) => {
    if (url.includes('generativelanguage') || url.includes('tavily')) throw new TypeError('fetch failed');
    if (url.includes('photon')) return json({ features: [{ geometry: { coordinates: [valley.lon, valley.lat] }, properties: { name: 'Stubaital' } }] });
    if (url.includes('overpass')) return new Response('busy', { status: 504 });
    if (url.includes('brouter')) {
      routed += 1;
      return routed === 2 ? new Response('position not mapped', { status: 400 }) : brouterAnswer(url);
    }
    throw new Error(`unexpected ${url}`);
  };
  const app = Fastify();
  registerPlanningRoutes(app, { config: configFromEnv({}), fetch: f as never, now: NOW });
  const res = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence: 'Tageswanderung im Stubaital', trip: { days: 2, groupSize: 3, children: true } } });
  const plan = lines(res.body).at(-1).plan;
  assert.deepEqual([plan.intent.days.value, plan.intent.days.source, plan.intent.groupSize.value, plan.intent.children.value], [2, 'explicit', 3, true]);
  const it = plan.itineraries[0];
  assert.deepEqual(it.failedDays, [2]);
  assert.ok(it.days[1].routingError.includes('BRouter HTTP 400'));
  const made = await app.inject({ method: 'POST', url: '/planning/tour', payload: { plan, itineraryId: it.id } });
  assert.equal(made.statusCode, 422);
  assert.match(made.json().error, /Tag 2/);
});
