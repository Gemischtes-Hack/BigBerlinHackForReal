import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { exampleTour } from '@wander/contracts/fixtures';
import type { TourBriefing } from '@wander/briefing';
import { buildApp } from '../src/app.ts';
import { configFromEnv } from '../src/planning/providers.ts';
import { LocalTourStore, PostgresTourStore } from '../src/persistence/tours.ts';
import { connectEmbeddedPostgres, PostgresUserStore } from '../src/persistence/postgres.ts';
import type { VoiceFetch } from '../src/voice/gradium.ts';

// Responses recorded with `npm run record:briefing -w @wander/api`; no test reaches the network.
const DIR = new URL('../recorded/briefing/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('meta.json', DIR), 'utf8')) as { factsAt: string; model: string };
const recorded = (lang: 'de' | 'en') => readFileSync(new URL(`gemini-${lang}.json`, DIR), 'utf8');
const now = () => Date.parse(meta.factsAt);
const config = { ...configFromEnv({}), geminiKey: 'recorded', geminiModel: meta.model };

type Calls = { url: string; body: { systemInstruction: { parts: { text: string }[] }; contents: { parts: { text: string }[] }[] } }[];
function replay(body: (lang: 'de' | 'en') => string, status = 200) {
  const calls: Calls = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as Calls[number]['body'];
    calls.push({ url, body: request });
    const lang = request.systemInstruction.parts[0]!.text.includes('briefing in German') ? 'de' : 'en';
    return new Response(body(lang), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

async function post(app: ReturnType<typeof buildApp>, payload: Record<string, unknown>) {
  const response = await app.inject({ method: 'POST', url: '/briefing', payload: { tour: exampleTour, ...payload } });
  return { status: response.statusCode, body: response.json() as { briefing: TourBriefing; stored: boolean } };
}

test('a recorded Gemini rephrasing that passes validation becomes the briefing', async () => {
  for (const lang of ['de', 'en'] as const) {
    const { fetch, calls } = replay(recorded);
    const app = buildApp({ now, briefing: { config, fetch } });
    const { status, body } = await post(app, { lang });
    assert.equal(status, 200);
    const { briefing } = body;
    assert.equal(briefing.method, 'gemini', briefing.fallbackReason ?? '');
    assert.equal(briefing.model, meta.model);
    assert.equal(briefing.lang, lang);
    assert.ok(briefing.text.includes(lang === 'de' ? '983 m' : '983 m of ascent'));
    assert.ok(briefing.text.endsWith(briefing.closing));
    assert.ok(briefing.sources.some((source) => source.id === 'ev-weather-b' && source.status === 'unavailable'));
    assert.equal(calls.length, 1);
    assert.match(calls[0]!.url, /generativelanguage\.googleapis\.com/);
    // The model sees only the numbered facts, never the raw tour.
    const prompt = calls[0]!.body.contents[0]!.parts[0]!.text;
    assert.ok(prompt.startsWith('Facts (JSON):'));
    assert.ok(!prompt.includes('"geometry"'));
    assert.equal(body.stored, false);
  }
});

test('an invented number in the recorded answer falls back to the template', async () => {
  const tampered = (lang: 'de' | 'en') => recorded(lang).replace('983 m', '1083 m');
  const app = buildApp({ now, briefing: { config, fetch: replay(tampered).fetch } });
  const { briefing } = (await post(app, { lang: 'de' })).body;
  assert.equal(briefing.method, 'template');
  assert.match(briefing.fallbackReason!, /Zahlen ohne Beleg: 1083/);
  assert.equal(briefing.sentences.length, briefing.facts.length);
  assert.ok(briefing.text.includes('983 m Aufstieg'));
});

test('a reassuring answer is rejected', async () => {
  const tampered = () => recorded('de').replace('Das ist ein erfundenes Beispiel', 'Die Tour ist sicher, das ist ein erfundenes Beispiel');
  const app = buildApp({ now, briefing: { config, fetch: replay(tampered).fetch } });
  const { briefing } = (await post(app, { lang: 'de' })).body;
  assert.equal(briefing.method, 'template');
  assert.match(briefing.fallbackReason!, /beruhigt/);
  assert.ok(!/\bsicher\b/i.test(briefing.text));
});

test('without Gemini or on a provider error the template answers', async () => {
  const offline = buildApp({ now, briefing: { config: configFromEnv({}), fetch: async () => { throw new Error('no network in tests'); } } });
  const plain = (await post(offline, {})).body.briefing;
  assert.deepEqual([plain.method, plain.fallbackReason, plain.lang], ['template', 'Gemini nicht konfiguriert', 'de']);
  const failing = buildApp({ now, briefing: { config, fetch: replay(() => '{"error":{"message":"quota"}}', 429).fetch } });
  const failed = (await post(failing, { lang: 'en' })).body.briefing;
  assert.equal(failed.method, 'template');
  assert.match(failed.fallbackReason!, /Gemini nicht verfügbar: Gemini HTTP 429 quota/);
  assert.equal(failed.lang, 'en');
});

test('a regional bulletin summary is used only when well-formed', async () => {
  const app = buildApp({ now, briefing: { config: configFromEnv({}) } });
  const bulletin = { providerName: 'Euregio', status: 'ok', checkedAt: '2026-10-10T04:00:00Z', sourceUrl: 'javascript:alert(1)', stages: [{ id: 'stage-3', maxLevel: 2, validFrom: '2026-10-09T15:00:00Z', validUntil: '2026-10-10T15:00:00Z' }, { id: 'stage-1', maxLevel: 9, validFrom: 'x', validUntil: 'y' }] };
  const { briefing } = (await post(app, { bulletin })).body;
  const lines = briefing.facts.filter((fact) => fact.topic === 'bulletin');
  assert.equal(lines.length, 1);
  assert.match(lines[0]!.text, /Stufe 2 von 5 auf Etappe 3/);
  assert.equal(briefing.sources.find((source) => source.id === 'regional-bulletin')!.url, undefined);
  assert.equal((await post(app, { bulletin: { providerName: 3 } })).body.briefing.facts.some((fact) => fact.topic === 'bulletin'), false);
});

test('an unreadable tour is refused', async () => {
  const app = buildApp({ now, briefing: { config } });
  const response = await app.inject({ method: 'POST', url: '/briefing', payload: { tour: { title: 'x' } } });
  assert.equal(response.statusCode, 422);
});

test('the store keeps the latest briefing per language with the account tour', async () => {
  const store = new LocalTourStore();
  const id = await store.importRoute('alice', { tour: exampleTour, trip: { days: 3, groupSize: 1, children: false } });
  const document = (lang: 'de' | 'en', text: string) => ({ ...JSON.parse(JSON.stringify({ schema: 'wander.briefing/1', tourId: id, lang, text, facts: [], sources: [] })) }) as TourBriefing;
  assert.equal(await store.putBriefing('alice', id, document('de', 'eins')), true);
  assert.equal(await store.putBriefing('alice', id, document('de', 'zwei')), true);
  assert.equal(await store.putBriefing('alice', id, document('en', 'one')), true);
  assert.equal(await store.putBriefing('bob', id, document('de', 'fremd')), false);
  const kept = await store.briefings('alice', id);
  assert.deepEqual([kept.de?.text, kept.en?.text], ['zwei', 'one']);
  assert.deepEqual(await store.briefings('bob', id), {});
  assert.equal(await store.putBriefing('alice', randomUUID(), document('de', 'x')), false);
});

test('Gradium speech replays the recorded stream into one WAV', async () => {
  const ndjson = gunzipSync(readFileSync(new URL('gradium-tts.ndjson.gz', DIR))).toString();
  let seen: { url: string; key: string } | undefined;
  const fetch: VoiceFetch = async (url, init) => {
    seen = { url, key: (init.headers as Record<string, string>)['x-api-key']! };
    return { ok: true, status: 200, text: async () => ndjson };
  };
  const app = buildApp({ voice: { apiKey: () => 'recorded-key', fetch } });
  const response = await app.inject({ method: 'POST', url: '/voice/speak', payload: { text: 'Briefing bereit.', lang: 'de' } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['content-type'], 'audio/wav');
  assert.equal(response.rawPayload.subarray(0, 4).toString(), 'RIFF');
  assert.ok(response.rawPayload.length > 1000);
  assert.match(seen!.url, /eu\.api\.gradium\.ai\/api\/speech\/tts$/);
  assert.ok(!response.body.includes('recorded-key'));
});

test('PostgreSQL keeps briefings per account tour and drops them with the tour', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wander-briefing-db-'));
  const db = await connectEmbeddedPostgres(directory);
  try {
    const users = new PostgresUserStore(db);
    const owner = randomUUID();
    await users.add({ id: owner, email: `${owner}@wander.test`, passwordHash: 'fixture', phone: '490000000003', createdAt: '2026-11-28' });
    const store = new PostgresTourStore(db);
    const id = await store.importRoute(owner, { tour: exampleTour, trip: { days: 3, groupSize: 1, children: false } });
    const app = buildApp({ now, briefing: { config: configFromEnv({}) } });
    const { briefing } = (await post(app, { lang: 'en' })).body;
    assert.equal(await store.putBriefing(owner, id, { ...briefing, tourId: id }), true);
    assert.equal(await store.putBriefing(randomUUID(), id, briefing), false);
    assert.equal((await store.briefings(owner, id)).en?.text, briefing.text);
    assert.equal(await store.remove(owner, id), true);
    assert.deepEqual(await store.briefings(owner, id), {});
  } finally {
    await db.end();
    await rm(directory, { recursive: true, force: true });
  }
});

const pcmStream = gunzipSync(readFileSync(new URL('gradium-tts-pcm.ndjson.gz', DIR))).toString();
/** Replays the recorded PCM stream in uneven pieces, as the network delivers it. */
function streamingVoice(calls: string[] = []): VoiceFetch {
  return async (url, init) => {
    calls.push(JSON.parse(String(init.body)).text as string);
    const bytes = new TextEncoder().encode(pcmStream);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < bytes.length; at += 4093) controller.enqueue(bytes.subarray(at, at + 4093));
        controller.close();
      },
    });
    return Object.assign({ ok: true, status: 200, text: async () => pcmStream }, { body });
  };
}

test('streamed speech forwards Gradium PCM as it arrives', async () => {
  const app = buildApp({ voice: { apiKey: () => 'recorded-key', fetch: streamingVoice() } });
  const response = await app.inject({ method: 'POST', url: '/voice/speak/stream', payload: { text: 'Briefing bereit.', lang: 'de' } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['content-type'], 'audio/L16; rate=48000; channels=1');
  assert.equal(response.headers['x-speech-source'], 'live');
  const expected = pcmStream.split('\n').filter((line) => line.includes('"type":"audio"'))
    .reduce((total, line) => total + Buffer.from((JSON.parse(line) as { audio: string }).audio, 'base64').length, 0);
  assert.equal(response.rawPayload.length, expected);
  assert.equal(expected % 2, 0);
  const failing = buildApp({ voice: { apiKey: () => 'k', fetch: async () => ({ ok: false, status: 500, text: async () => '' }) } });
  assert.equal((await failing.inject({ method: 'POST', url: '/voice/speak/stream', payload: { text: 'Hallo' } })).statusCode, 502);
});

test('a new briefing prepares speech for its first sentence', async () => {
  const calls: string[] = [];
  const app = buildApp({ now, briefing: { config: configFromEnv({}) }, voice: { apiKey: () => 'recorded-key', fetch: streamingVoice(calls) } });
  const { briefing } = (await post(app, { lang: 'de' })).body;
  const first = briefing.sentences[0]!.text;
  assert.deepEqual(calls, [first]);
  const response = await app.inject({ method: 'POST', url: '/voice/speak/stream', payload: { text: first, lang: 'de' } });
  assert.equal(response.headers['x-speech-source'], 'prepared');
  assert.ok(response.rawPayload.length > 0);
  assert.equal(calls.length, 1, 'the prepared audio is replayed, not requested again');
});

test('an NDJSON client gets the template at once, then the rephrased briefing', async () => {
  const app = buildApp({ now, briefing: { config, fetch: replay(recorded).fetch } });
  const response = await app.inject({ method: 'POST', url: '/briefing', headers: { accept: 'application/x-ndjson' }, payload: { tour: exampleTour, lang: 'de' } });
  const [draft, result] = response.body.trim().split('\n').map((line) => JSON.parse(line) as { type: string; briefing: TourBriefing });
  assert.equal(draft!.type, 'draft');
  assert.equal(draft!.briefing.method, 'template');
  assert.equal(result!.type, 'result');
  assert.equal(result!.briefing.method, 'gemini');
});

test('prepared speech is replayed while it is still being produced, by every listener', async () => {
  const { SpeechCache } = await import('../src/voice/stream.ts');
  const cache = new SpeechCache();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  cache.warm('Satz.', 'de', async function* () {
    yield new Uint8Array([1, 2]);
    await gate;
    yield new Uint8Array([3, 4]);
  });
  const collect = async () => { const out: number[] = []; for await (const chunk of cache.get('Satz.', 'de')!) out.push(...chunk); return out; };
  const [a, b] = [collect(), collect()];
  await new Promise((resolve) => setTimeout(resolve, 5));
  release();
  assert.deepEqual(await a, [1, 2, 3, 4]);
  assert.deepEqual(await b, [1, 2, 3, 4]);
  cache.warm('Kaputt.', 'de', async function* () { throw new Error('no voice'); });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(cache.get('Kaputt.', 'de'), undefined);
});
