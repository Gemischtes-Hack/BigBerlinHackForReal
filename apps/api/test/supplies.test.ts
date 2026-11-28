import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { GearResult, MealsResult, TripSummary } from '@wander/supplies';
import { buildApp } from '../src/app.ts';
import { DEV_CODE, devVerifier } from '../src/auth/dev.ts';
import { hashPassword } from '../src/auth/password.ts';
import { MemoryUserStore } from '../src/auth/users.ts';
import { configFromEnv } from '../src/planning/providers.ts';
import { JsonProfileStore, MemoryProfileStore } from '../src/supplies/store.ts';

const trip: TripSummary = {
  title: 'Watzmannhaus',
  region: 'Berchtesgaden',
  startDate: '2027-07-10',
  groupSize: 2,
  days: [
    { day: 1, date: '2027-07-10', fromName: 'Wimbachbrücke', toName: 'Watzmannhaus', km: 8, ascentM: 1300, descentM: 0, hours: 4, maxElevationM: 1930, overnight: 'hut' },
    { day: 2, date: '2027-07-11', fromName: 'Watzmannhaus', toName: 'Wimbachbrücke', km: 8, ascentM: 0, descentM: 1300, hours: 3, maxElevationM: 1930, overnight: 'none' },
  ],
  conditions: { minTempC: 4, wet: true },
};

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const gemini = (data: unknown) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 40 } });

/** Stubbed Gemini and Tavily; counts calls per kind. */
function providers() {
  const calls = { gear: 0, tiers: 0, meals: 0, tavily: 0 };
  const fetch = async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    if (url.includes('tavily')) {
      calls.tavily += 1;
      const q = String(body.query);
      return json({
        results: [
          { title: `Test ${q}`, url: `https://test.example/${encodeURIComponent(q)}`, content: 'Testsieger Vaude Croz 3L für 199,95 €. Preistipp: Decathlon MT500 ab 59,99 €. Clif Bar Riegel 1,79 € bei dm.' },
          { title: 'Shop', url: 'https://shop.example/x', content: 'Ohne Preise.' },
        ],
      });
    }
    if (url.includes('generativelanguage')) {
      const system = String(body.systemInstruction?.parts?.[0]?.text ?? '');
      assert.equal(body.generationConfig.responseMimeType, 'application/json');
      assert.ok(body.generationConfig.responseSchema);
      if (system.includes('Bergführer')) {
        calls.gear += 1;
        return gemini({
          extra: [{ id: 'x1', name: 'Hüttenschuhe', category: 'Schuhe', why: 'Hüttenpflicht', optional: true, query: 'Hüttenschuhe leicht 2027 Test Preis' }],
          matches: [{ needId: 'isojacke', ownedId: 'fleece' }, { needId: 'schuhe', ownedId: 'nicht-da' }],
        });
      }
      if (system.includes('ausschließlich anhand')) {
        calls.tiers += 1;
        const url = body.contents[0].parts[0].text.match(/URL: (\S+)/)[1];
        return gemini({
          tiers: [
            { tier: 'Budget', product: 'MT500', brand: 'Decathlon', priceEur: 59.99, sourceUrl: url, why: 'günstig' },
            { tier: 'Mittelklasse', product: 'Erfunden 2000', brand: 'Fantasie', priceEur: 120, sourceUrl: url, why: '' },
            { tier: 'Premium', product: 'Croz 3L', brand: 'Vaude', priceEur: 249, sourceUrl: url, why: 'robust' },
          ],
        });
      }
      calls.meals += 1;
      const item = (name: string, kcal: number, origin = 'mitnehmen') => ({ name, amount: '1', kcal, carbsG: Math.round(kcal / 8), origin });
      return gemini({
        strategy: 'Hütte abends, unterwegs Riegel.',
        days: [
          { day: 1, note: 'Abendessen auf der Hütte', meals: [{ slot: 'Frühstück', items: [item('Porridge', 600)] }, { slot: 'Unterwegs', items: [item('Riegel', 800)] }, { slot: 'Abend', items: [item('Halbpension', 1200, 'unterkunft')] }] },
          { day: 2, note: '', meals: [{ slot: 'Frühstück', items: [item('Hüttenfrühstück', 700, 'unterkunft')] }, { slot: 'Unterwegs', items: [item('Riegel', 500)] }] },
        ],
        shopping: [
          { product: 'Müsliriegel', example: 'Clif Bar', quantity: '8 Stück', shop: 'dm', weightG: 544, priceEur: 1.79, sourceUrl: 'https://test.example/' + encodeURIComponent('Energieriegel Wandern dm Preis 2027') },
          { product: 'Nüsse', example: 'Erfundene Nuss', quantity: '400 g', shop: 'dm', weightG: 400, priceEur: 6, sourceUrl: 'https://erfunden.example' },
        ],
        fuel: [{ product: 'Gel', shop: 'Decathlon', when: 'Aufstieg', why: 'Reserve' }],
        notes: ['Preise teils geschätzt'],
      });
    }
    throw new Error(`unexpected ${url}`);
  };
  return { calls, fetch };
}

async function signedIn(store = new MemoryProfileStore(), stub = providers(), maxResearch?: number) {
  const users = new MemoryUserStore();
  users.add({ id: 'user-1', email: 'anna@example.org', passwordHash: hashPassword('richtig-langes-passwort'), phone: '491700000001', createdAt: '2026-11-01T00:00:00Z' });
  const app = buildApp(
    {},
    { auth: { users, sessionSecret: 's', verifier: devVerifier(() => {}) } },
    {},
    { config: { ...configFromEnv({}), geminiKey: 'g', tavilyKey: 't' }, fetch: stub.fetch as never, store, now: () => Date.parse('2026-11-28T10:00:00Z'), ...(maxResearch ? { maxResearch } : {}) },
  );
  const form = { 'content-type': 'application/x-www-form-urlencoded' };
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: form, payload: 'email=anna%40example.org&password=richtig-langes-passwort' });
  const challenge = login.cookies.find((c) => c.name === 'wander_challenge')!;
  const code = await app.inject({ method: 'POST', url: '/api/auth/code', headers: { ...form, cookie: `wander_challenge=${challenge.value}` }, payload: `code=${DEV_CODE}` });
  const session = code.cookies.find((c) => c.name === 'wander_session' && c.value)!;
  return { app, cookie: `wander_session=${session.value}`, store, stub };
}

const lines = (body: string) => body.trim().split('\n').map((l) => JSON.parse(l));

test('profile and gear need an account and are stored per account', async () => {
  const { app, cookie, store } = await signedIn();
  assert.equal((await app.inject({ url: '/api/profile' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/supplies/gear', payload: { trip } })).statusCode, 401);
  const empty = await app.inject({ url: '/api/profile', headers: { cookie } });
  assert.deepEqual(empty.json(), { profile: {}, gear: [] });
  const saved = await app.inject({ method: 'PUT', url: '/api/profile', headers: { cookie }, payload: { profile: { weightKg: 70, heightCm: 900, diet: 'vegan' } } });
  assert.deepEqual(saved.json().profile, { weightKg: 70, diet: 'vegan' });
  const gear = await app.inject({ method: 'PUT', url: '/api/gear', headers: { cookie }, payload: { gear: [{ name: 'Fleecejacke', category: 'Kleidung', weightG: 350 }, { name: ' ' }] } });
  assert.equal(gear.json().gear.length, 1);
  assert.match(gear.json().gear[0].id, /^[\w-]+$/);
  assert.equal(store.get('user-1').profile.diet, 'vegan');
  assert.equal(store.get('user-1').gear[0]!.name, 'Fleecejacke');
});

test('JsonProfileStore writes atomically with mode 0600 and reads back', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'wander-profiles-')), 'profiles.json');
  const store = new JsonProfileStore(path);
  store.put('u', { profile: { weightKg: 60 }, gear: [] });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).u.profile.weightKg, 60);
  assert.equal(new JsonProfileStore(path).get('u').profile.weightKg, 60);
});

test('gear: owned items are marked, missing ones get cited tiers only, research is capped and cached', async () => {
  const { app, cookie, stub } = await signedIn(new MemoryProfileStore(), providers(), 3);
  await app.inject({
    method: 'PUT',
    url: '/api/gear',
    headers: { cookie },
    payload: { gear: [{ id: 'jacke', name: 'Gore-Tex Regenjacke', category: 'Kleidung' }, { id: 'fleece', name: 'Warmes Ding', category: 'Kleidung' }] },
  });
  const res = await app.inject({ method: 'POST', url: '/api/supplies/gear', headers: { cookie }, payload: { trip } });
  const events = lines(res.body);
  assert.equal(events[0].type, 'progress');
  const last = events.at(-1);
  assert.equal(last.type, 'result', JSON.stringify(last));
  const result = last.result as GearResult;
  const byId = new Map(result.lines.map((l) => [l.id, l]));
  assert.equal(byId.get('regenjacke')!.owned!.id, 'jacke');
  assert.equal(byId.get('isojacke')!.owned!.id, 'fleece', 'Gemini match accepted');
  assert.equal(byId.get('schuhe')!.owned, null, 'unknown owned id ignored');
  assert.ok(result.lines.some((l) => l.from === 'ki' && l.name === 'Hüttenschuhe'));
  const researched = result.lines.filter((l) => l.research?.status === 'ok');
  assert.equal(researched.length, 3);
  for (const line of researched) {
    assert.deepEqual(line.research!.picks.map((p) => [p.tier, p.brand, p.priceEur]), [
      ['Budget', 'Decathlon', 59.99],
      // Gemini's 249 € is not in the source and is dropped; the shop search finds 199,95 € next to the product.
      ['Premium', 'Vaude', 199.95],
    ]);
    assert.ok(line.research!.picks.every((p) => p.sourceUrl.startsWith('https://test.example/')));
    const premium = line.research!.picks.find((p) => p.tier === 'Premium')!;
    assert.equal(premium.priceUrl, `https://test.example/${encodeURIComponent('Vaude Croz 3L Preis')}`);
  }
  assert.ok(result.lines.some((l) => l.research?.status === 'nicht-recherchiert'));
  // Three item searches plus one shared price search.
  assert.equal(result.cost.tavilySearches, 4);
  assert.equal(stub.calls.tiers, 3);

  const again = lines((await app.inject({ method: 'POST', url: '/api/supplies/gear', headers: { cookie }, payload: { trip } })).body).at(-1).result as GearResult;
  assert.equal(again.cost.tavilySearches, 0);
  assert.equal(again.cost.cachedSearches, 3);
  assert.equal(stub.calls.tiers, 3);
});

test('gear without Gemini falls back to the rules and says so', async () => {
  const stub = providers();
  const failing = { calls: stub.calls, fetch: async (url: string, init?: RequestInit) => (url.includes('generativelanguage') ? new Response('{}', { status: 500 }) : stub.fetch(url, init)) };
  const { app, cookie } = await signedIn(new MemoryProfileStore(), failing);
  const result = lines((await app.inject({ method: 'POST', url: '/api/supplies/gear', headers: { cookie }, payload: { trip } })).body).at(-1).result as GearResult;
  assert.equal(result.aiAvailable, false);
  assert.ok(result.notes.some((n) => n.includes('KI nicht erreichbar')));
  assert.ok(result.lines.every((l) => l.from === 'regel'));
  assert.ok(result.lines.filter((l) => l.research).every((l) => l.research!.status !== 'ok'));
});

test('meals: incomplete profile is a German 400; otherwise need vs plan is recomputed and sources checked', async () => {
  const { app, cookie } = await signedIn();
  const bad = await app.inject({ method: 'POST', url: '/api/supplies/meals', headers: { cookie }, payload: { trip } });
  assert.equal(bad.statusCode, 400);
  assert.match(bad.json().message, /Körpergewicht und Körpergröße/);
  const invalid = await app.inject({ method: 'POST', url: '/api/supplies/meals', headers: { cookie }, payload: { trip: { ...trip, days: [] } } });
  assert.equal(invalid.statusCode, 400);

  await app.inject({ method: 'PUT', url: '/api/profile', headers: { cookie }, payload: { profile: { weightKg: 70, heightCm: 175, age: 30, sex: 'f' } } });
  const res = await app.inject({ method: 'POST', url: '/api/supplies/meals', headers: { cookie }, payload: { trip } });
  const last = lines(res.body).at(-1);
  assert.equal(last.type, 'result', JSON.stringify(last));
  const result = last.result as MealsResult;
  assert.equal(result.energy.length, 2);
  assert.deepEqual(result.balance.map((b) => b.plannedKcal), [2600, 1200]);
  assert.equal(result.balance[0]!.needKcal, result.energy[0]!.totalKcal);
  const [riegel, nuss] = result.plan.shopping;
  assert.equal(riegel!.priceFrom, 'quelle');
  assert.equal(riegel!.example, 'Clif Bar');
  assert.equal(nuss!.sourceUrl, undefined);
  assert.equal(nuss!.example, undefined);
  assert.equal(nuss!.priceFrom, 'schätzung');
  assert.deepEqual(result.totals, { carriedWeightG: 944, totalEur: 7.79, confirmedEur: 1.79 });
  assert.equal(result.sources.length, 1);
  assert.ok(result.assumptions.some((a) => a.includes('2 Personen')));
});
