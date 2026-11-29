import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { NO_PLACE, WORDS_NEEDED } from '../src/planning/plan.ts';
import { registerPlanningRoutes } from '../src/planning/routes.ts';
import { configFromEnv } from '../src/planning/providers.ts';

const lines = (body: string) => body.trim().split('\n').map((line) => JSON.parse(line) as { type: string; message?: string });
const offline = async () => { throw new TypeError('fetch failed'); };

async function ask(sentence: string, geminiKey?: string) {
  const app = Fastify();
  registerPlanningRoutes(app, { config: { ...configFromEnv({}), ...(geminiKey ? { geminiKey } : {}) }, fetch: offline as never, now: () => Date.parse('2026-11-29T10:00:00Z') });
  const response = await app.inject({ method: 'POST', url: '/planning/plan', payload: { sentence } });
  return lines(response.body).at(-1)!;
}

test('a request of emoji only is asked to be put in words', async () => {
  assert.deepEqual(await ask('🏔️🥾🌲 ⛺️ 🍺'), { type: 'error', message: WORDS_NEEDED });
});

test('without Gemini a request without a recognisable place is not planned around a default region', async () => {
  assert.deepEqual(await ask('Kesch-Trek Etappe 2', 'key'), { type: 'error', message: NO_PLACE });
});

test('unreachable providers are named in words, not as "fetch failed"', async () => {
  const last = await ask('Rundweg im Stubaital, 12 km', 'key');
  assert.equal(last.type, 'error');
  assert.equal(last.message, 'Die Karten- und Routendienste sind gerade nicht erreichbar. Bitte versuche es gleich noch einmal.');
});
