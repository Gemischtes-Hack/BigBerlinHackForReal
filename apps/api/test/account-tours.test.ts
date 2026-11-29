import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { buildItinerary, normalizeIntent, type Coord, type ItineraryDraft } from '@wander/planning';
import { connectEmbeddedPostgres, connectPostgres, PostgresProfileStore, PostgresUserStore } from '../src/persistence/postgres.ts';
import { buildApp } from '../src/app.ts';
import { devVerifier } from '../src/auth/dev.ts';
import { SESSION_COOKIE, signSession } from '../src/auth/session.ts';
import { LocalTourStore, PostgresTourStore, type TourStore } from '../src/persistence/tours.ts';
import type { PlanResult } from '../src/planning/plan.ts';
import type { GearResult, MealsResult, TourSupplyResults, TripSummary } from '@wander/supplies';
import { configFromEnv } from '../src/planning/providers.ts';

const now = '2026-11-28';
const start = { name: 'Start', lon: 7.7, lat: 46 };
const end = { name: 'Ziel', lon: 7.72, lat: 46.04 };
const coordinates: Coord[] = [[start.lon, start.lat, 1600], [end.lon, end.lat, 1800]];
const intent = normalizeIntent({ region: 'Zermatt', days: 1 }, now);
const draft: ItineraryDraft = { title: exampleTour.title, summary: '', stages: [{ day: 1, startName: start.name, endName: end.name, waypoints: [start, end], overnight: { type: 'none', name: '' } }] };
const plan: PlanResult = {
  intent, intentSource: 'regeln', revision: 1, notes: [], places: [], start, alternatives: [],
  evidence: { status: 'ok', sources: [] }, warnings: [], assumptions: [],
  itineraries: [buildItinerary('alt-1', 'Variante 1', draft, [coordinates], intent)],
  planner: { kind: 'regeln', model: null, geminiCalls: 0, toolCalls: 0, routerCalls: 1, durationMs: 1 },
};
const gear: GearResult = { lines: [], aiAvailable: false, searchAvailable: false, notes: ['aktuell'], cost: { geminiCalls: 0, inputTokens: 0, outputTokens: 0, tavilySearches: 0, cachedSearches: 0, ms: 0 } };

async function exerciseTours(store: TourStore, owner: string, other: string) {
  const requestId = randomUUID();
  const first = await store.recordPlan(owner, requestId, plan);
  const id = first.routeIds?.['alt-1'];
  assert.ok(id);
  const retry = await store.recordPlan(owner, requestId, plan);
  assert.deepEqual(retry.routeIds, first.routeIds);
  assert.equal((await store.list(owner, 0)).length, 1);
  assert.equal(await store.get(other, id), undefined);
  assert.equal(await store.remove(other, id), false);
  assert.equal(await store.beginSupply(other, id), undefined);
  assert.equal((await store.list(owner, 0, true)).length, 0);
  assert.equal(await store.save(owner, id), true);
  assert.equal((await store.list(owner, 0, true))[0]?.id, id);
  assert.ok((await store.get(owner, id))?.savedAt);
  assert.deepEqual((await store.get(owner, id))?.settings, { departureShiftMin: 0, stage: null, updatedAt: null });
  assert.equal(await store.updateSettings(other, id, { departureShiftMin: 60 }), undefined);
  assert.equal((await store.updateSettings(owner, id, { departureShiftMin: 60 }))?.departureShiftMin, 60);
  const both = await store.updateSettings(owner, id, { stage: 2 });
  assert.equal(both?.departureShiftMin, 60, 'a stage change keeps the start shift');
  assert.equal(both?.stage, 2);
  assert.equal((await store.get(owner, id))?.settings.stage, 2);
  assert.equal((await store.list(owner, 0, true))[0]?.settingsUpdatedAt, both?.updatedAt);
  const old = await store.beginSupply(owner, id);
  const latest = await store.beginSupply(owner, id);
  assert.ok(old && latest);
  await store.putSupply(owner, id, 'gear', latest, gear);
  await store.putSupply(owner, id, 'gear', old, { ...gear, notes: ['älter'] });
  assert.deepEqual((await store.supplies(owner, id)).gear?.result.notes, ['aktuell']);
  assert.equal(await store.remove(owner, id), true);
  assert.deepEqual(await store.supplies(owner, id), {});
  assert.equal(await store.get(owner, id), undefined);
}

test('local development store isolates tours and keeps the latest supply result', async () => {
  await exerciseTours(new LocalTourStore(), 'alice', 'bob');
});

test('local PostgreSQL keeps private gear and meals after API and database restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wander-embedded-db-'));
  const owner = randomUUID();
  const other = randomUUID();
  const sessionSecret = 'local-supplies-restart-test';
  const headers = (id = owner) => ({ cookie: `${SESSION_COOKIE}=${signSession(sessionSecret, id, Date.now() + 60_000).token}` });
  const trip: TripSummary = {
    title: 'Zermatt', region: 'Zermatt', startDate: now, groupSize: 1,
    days: [{ day: 1, date: now, fromName: 'Start', toName: 'Ziel', km: 5, ascentM: 200, descentM: 100, hours: 2, maxElevationM: 1800, overnight: 'none' }],
  };
  let providerOffline = false;
  const makeApp = (pool: Awaited<ReturnType<typeof connectEmbeddedPostgres>>) => buildApp({}, {
    tours: new PostgresTourStore(pool), auth: { users: new PostgresUserStore(pool), sessionSecret, verifier: devVerifier(() => {}) },
  }, {}, {
    store: new PostgresProfileStore(pool),
    config: { ...configFromEnv({}), geminiKey: 'synthetic' },
    fetch: async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { contents: { parts: { text: string }[] }[]; systemInstruction: { parts: { text: string }[] } };
      const prompt = request.contents[0]!.parts[0]!.text;
      if (providerOffline) return new Response('{}', { status: 503 });
      const data = request.systemInstruction.parts[0]!.text.includes('Bergführer')
        ? { extra: [{ name: prompt.includes('Änderungswunsch: "Leichte Ersatzhandschuhe"') && prompt.includes('Bisherige Liste:') ? 'Ersatzhandschuhe' : 'Handwärmer', category: 'Kleidung', optional: true }] }
        : { days: [{ day: 1, meals: [{ slot: 'Frühstück', items: [{ name: prompt.includes('Änderungswunsch: "Bitte Haferflocken"') && prompt.includes('Bisherige Mahlzeiten:') ? 'Haferflocken' : 'Brot', kcal: 500 }] }] }] };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] });
    },
  });
  let routeId: string | undefined;
  let expected: TourSupplyResults | undefined;
  try {
    const db = await connectEmbeddedPostgres(directory);
    const app = makeApp(db);
    try {
      const users = new PostgresUserStore(db);
      await users.add({ id: owner, email: `${owner}@wander.test`, passwordHash: 'fixture', phone: '490000000001', createdAt: now });
      await users.add({ id: other, email: `${other}@wander.test`, passwordHash: 'fixture', phone: '490000000002', createdAt: now });
      await new PostgresProfileStore(db).patch(owner, { profile: { weightKg: 64, heightCm: 175 } });
      await exerciseTours(new PostgresTourStore(db), owner, other);
      const created = await new PostgresTourStore(db).recordPlan(owner, randomUUID(), plan);
      routeId = created.routeIds?.['alt-1'];
      assert.ok(routeId);

      const generate = async (kind: 'gear' | 'meals', comment?: string) => {
        const response = await app.inject({ method: 'POST', url: `/api/supplies/${kind}`, headers: headers(), payload: { trip, routeId, comment } });
        assert.equal(response.statusCode, 200, response.body);
        return JSON.parse(response.body.trim().split('\n').at(-1)!);
      };
      assert.equal((await generate('gear')).type, 'result');
      assert.equal((await generate('meals')).type, 'result');
      const gearEdit = await generate('gear', 'Leichte Ersatzhandschuhe');
      const mealsEdit = await generate('meals', 'Bitte Haferflocken');
      assert.equal(gearEdit.type, 'result');
      assert.equal(mealsEdit.type, 'result');
      assert.ok((gearEdit.result as GearResult).lines.some((line) => line.name === 'Ersatzhandschuhe'));
      assert.equal((mealsEdit.result as MealsResult).plan.days[0]?.meals[0]?.items[0]?.name, 'Haferflocken');
      providerOffline = true;
      assert.equal((await generate('gear')).type, 'error');
      assert.equal((await generate('meals', 'Bitte anderes Frühstück')).type, 'error');

      const get = await app.inject({ url: `/api/tours/${routeId}/supplies`, headers: headers() });
      assert.equal(get.statusCode, 200, get.body);
      expected = get.json<TourSupplyResults>();
      assert.deepEqual(expected.gear?.result, gearEdit.result);
      assert.deepEqual(expected.meals?.result, mealsEdit.result);
    } finally {
      await app.close();
      await db.end();
    }
    const reopened = await connectEmbeddedPostgres(directory);
    const fresh = makeApp(reopened);
    try {
      assert.equal((await new PostgresProfileStore(reopened).get(owner)).profile.weightKg, 64);
      const url = `/api/tours/${routeId}/supplies`;
      const results = await fresh.inject({ url, headers: headers() });
      assert.equal(results.statusCode, 200, results.body);
      assert.deepEqual(results.json(), expected);
      assert.equal((await fresh.inject({ url, headers: headers(other) })).statusCode, 404);
    } finally {
      await fresh.close();
      await reopened.end();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const databaseUrl = process.env['WANDER_TEST_DATABASE_URL'];
test('PostgreSQL accounts, profile patches and private tours survive another API connection', { skip: !databaseUrl }, async () => {
  const first = await connectPostgres(databaseUrl!);
  const second = await connectPostgres(databaseUrl!);
  const owner = randomUUID(), other = randomUUID();
  try {
    const legacyId = process.env['WANDER_TEST_LEGACY_ID'];
    if (legacyId) {
      assert.equal((await new PostgresUserStore(first).byEmail('migration@wander.test'))?.id, legacyId);
      assert.equal((await new PostgresProfileStore(second).get(legacyId)).profile.weightKg, 66);
    }
    await new PostgresUserStore(first).add({ id: owner, email: `${owner}@wander.test`, passwordHash: 'fake', phone: '490000000001', createdAt: `${now}T00:00:00Z` });
    assert.equal((await new PostgresUserStore(second).byId(owner))?.id, owner);
    const profilesA = new PostgresProfileStore(first), profilesB = new PostgresProfileStore(second);
    await Promise.all([profilesA.patch(owner, { profile: { weightKg: 64 } }), profilesB.patch(owner, { gear: [] })]);
    assert.deepEqual(await profilesB.get(owner), { profile: { weightKg: 64 }, gear: [] });
    const stores = [new PostgresTourStore(first), new PostgresTourStore(second)] as const;
    const sessionSecret = 'isolated-postgresql-test';
    const appA = buildApp({}, { tours: stores[0], auth: { users: new PostgresUserStore(first), sessionSecret, verifier: devVerifier(() => {}) } }, {}, { store: profilesA });
    const appB = buildApp({}, { tours: stores[1], auth: { users: new PostgresUserStore(second), sessionSecret, verifier: devVerifier(() => {}) } }, {}, { store: profilesB });
    const headers = () => ({ cookie: `${SESSION_COOKIE}=${signSession(sessionSecret, owner, Date.now() + 60_000).token}` });
    try {
      const updated = await appA.inject({ method: 'PUT', url: '/api/profile', headers: headers(), payload: { profile: { weightKg: 65 } } });
      assert.equal(updated.statusCode, 200, updated.body);
      assert.equal((await appB.inject({ url: '/api/profile', headers: headers() })).json().profile.weightKg, 65);
      const created = await stores[0].recordPlan(owner, randomUUID(), plan);
      const id = created.routeIds?.['alt-1'];
      assert.ok(id);
      const listed = await appB.inject({ url: '/api/tours', headers: headers() });
      assert.equal(listed.statusCode, 200, listed.body);
      assert.equal(listed.json().tours[0]?.id, id);
      assert.equal((await appB.inject({ url: `/api/tours/${id}`, headers: headers() })).json().tour.id, id);
      assert.equal((await appB.inject({ url: `/api/tours/${id}` })).statusCode, 401);
      await stores[0].remove(owner, id);
      await exerciseTours(stores[1], owner, other);
      const imported = await appA.inject({ method: 'POST', url: '/api/tours/import', headers: headers(), payload: { tour: exampleTour } });
      assert.equal(imported.statusCode, 200, imported.body);
      const importedId = imported.json().id;
      const reopened = await appB.inject({ url: `/api/tours/${importedId}`, headers: headers() });
      assert.equal(reopened.json().tour.title, exampleTour.title);
      assert.ok(reopened.json().savedAt);
    } finally {
      await Promise.all([appA.close(), appB.close()]);
    }
  } finally {
    await first.query('DELETE FROM wander_accounts WHERE id = $1', [owner]);
    await Promise.all([first.end(), second.end()]);
  }
});

test('start time and stage changed on one device reach the other through the account and survive a restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wander-settings-db-'));
  const owner = randomUUID();
  const other = randomUUID();
  const sessionSecret = 'tour-settings-test';
  const headers = (id = owner) => ({ cookie: `${SESSION_COOKIE}=${signSession(sessionSecret, id, Date.now() + 60_000).token}` });
  const makeApp = (pool: Awaited<ReturnType<typeof connectEmbeddedPostgres>>) =>
    buildApp({}, { tours: new PostgresTourStore(pool), auth: { users: new PostgresUserStore(pool), sessionSecret, verifier: devVerifier(() => {}) } });
  try {
    let db = await connectEmbeddedPostgres(directory);
    let app = makeApp(db);
    let id = '';
    try {
      const users = new PostgresUserStore(db);
      await users.add({ id: owner, email: `${owner}@wander.test`, passwordHash: 'fixture', phone: '490000000001', createdAt: now });
      await users.add({ id: other, email: `${other}@wander.test`, passwordHash: 'fixture', phone: '490000000002', createdAt: now });
      id = (await app.inject({ method: 'POST', url: '/api/tours/import', headers: headers(), payload: { tour: exampleTour } })).json<{ id: string }>().id;
      const url = `/api/tours/${id}/settings`;
      assert.equal((await app.inject({ method: 'PATCH', url, headers: headers(), payload: { departureShiftMin: 'x' } })).statusCode, 400);
      assert.equal((await app.inject({ method: 'PATCH', url, headers: headers(), payload: { title: 'x' } })).statusCode, 400);
      assert.equal((await app.inject({ method: 'PATCH', url, headers: headers(other), payload: { departureShiftMin: 60 } })).statusCode, 404);
      assert.equal((await app.inject({ method: 'PATCH', url, payload: { departureShiftMin: 60 } })).statusCode, 401);
      const patched = await app.inject({ method: 'PATCH', url, headers: headers(), payload: { departureShiftMin: 60, stage: 1 } });
      assert.equal(patched.statusCode, 200, patched.body);
      assert.equal(patched.json().settings.departureShiftMin, 60);
    } finally {
      await app.close();
      await db.end();
    }
    db = await connectEmbeddedPostgres(directory);
    app = makeApp(db);
    try {
      const opened = await app.inject({ url: `/api/tours/${id}`, headers: headers() });
      assert.equal(opened.statusCode, 200, opened.body);
      const body = opened.json<{ tour: typeof exampleTour; settings: { departureShiftMin: number; stage: number; updatedAt: string } }>();
      assert.equal(Date.parse(body.tour.stages[0]!.departureAt) - Date.parse(exampleTour.stages[0]!.departureAt), 3_600_000);
      assert.equal(body.settings.stage, 1);
      const listed = await app.inject({ url: '/api/tours?saved=true', headers: headers() });
      assert.equal(listed.json().tours[0]?.settingsUpdatedAt, body.settings.updatedAt);
    } finally {
      await app.close();
      await db.end();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
