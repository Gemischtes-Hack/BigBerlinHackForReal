import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configFromEnv, geminiIntent } from '../src/planning/providers.ts';

test('the intent request asks Gemini 3 for low thinking and leaves older models alone', async () => {
  const bodies: { generationConfig?: { thinkingConfig?: unknown } }[] = [];
  const answer = async (_url: string, init?: { body?: unknown }) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"region":"Zermatt"}' }] } }] }));
  };
  for (const model of ['gemini-3.8-flash', 'gemini-2.5-flash']) {
    const intent = await geminiIntent({ ...configFromEnv({}), geminiKey: 'x', geminiModel: model }, answer as never, 'Tageswanderung ab Zermatt', '2026-11-29', AbortSignal.timeout(5000));
    assert.equal(intent.region, 'Zermatt');
  }
  assert.deepEqual(bodies.map((body) => body.generationConfig?.thinkingConfig), [{ thinkingLevel: 'low' }, undefined]);
});
