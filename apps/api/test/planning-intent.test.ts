import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configFromEnv, geminiIntent, geminiTurn } from '../src/planning/providers.ts';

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

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

test('a cut-off intent answer is asked for once more with a generous token limit', async () => {
  const bodies: { generationConfig: { maxOutputTokens?: number } }[] = [];
  const answers = [
    reply({ candidates: [{ content: { parts: [{ text: '{"region": "Zerm' }] }, finishReason: 'MAX_TOKENS' }] }),
    reply({ candidates: [{ content: { parts: [{ text: '{"region": "Zermatt"}' }] }, finishReason: 'STOP' }] }),
  ];
  const fetch = async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as never);
    return answers.shift()!;
  };
  const intent = await geminiIntent({ ...configFromEnv({}), geminiKey: 'x' }, fetch, 'Day hike from Zermatt', '2026-11-29', AbortSignal.timeout(5000));
  assert.equal(intent.region, 'Zermatt');
  assert.equal(bodies.length, 2);
  assert.ok((bodies[0]!.generationConfig.maxOutputTokens ?? 0) >= 4096);
});

test('an agent turn cut off without a tool call is retried once', async () => {
  let calls = 0;
  const fetch = async () => {
    calls += 1;
    return calls === 1
      ? reply({ candidates: [{ content: { parts: [{ text: 'I will now' }] }, finishReason: 'MAX_TOKENS' }] })
      : reply({ candidates: [{ content: { parts: [{ functionCall: { name: 'submit_plan', args: {} } }] }, finishReason: 'STOP' }] });
  };
  const turn = await geminiTurn({ ...configFromEnv({}), geminiKey: 'x' }, fetch, { system: 's', contents: [], tools: [] }, AbortSignal.timeout(5000));
  assert.equal(calls, 2);
  assert.equal(turn.content.parts[0]?.functionCall?.name, 'submit_plan');
});
