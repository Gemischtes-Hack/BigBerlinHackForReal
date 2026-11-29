import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { VoiceFetch } from '../src/voice/gradium.ts';

const pcm = Buffer.alloc(4800);

test('transcribe forwards PCM with the key server-side and joins text messages', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetch: VoiceFetch = async (url, init) => {
    seen = { url, init };
    const ndjson = ['{"type":"text","text":"Tagestour nach","start_s":0}', '{"type":"text","text":"Schwarzsee","start_s":1}', '{"type":"end_text","stop_s":2}'].join('\n');
    return { ok: true, status: 200, text: async () => ndjson };
  };
  const app = buildApp({ voice: { apiKey: () => 'test-key', fetch } });
  const response = await app.inject({ method: 'POST', url: '/voice/transcribe?sampleRate=24000', headers: { 'content-type': 'application/octet-stream' }, payload: pcm });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { text: 'Tagestour nach Schwarzsee', provider: 'gradium' });
  assert.match(seen!.url, /input_format=pcm_24000/);
  assert.equal((seen!.init.headers as Record<string, string>)['x-api-key'], 'test-key');
  assert.ok(!response.body.includes('test-key'));
});

test('provider failure returns 502 so the client offers typed input', async () => {
  const fetch: VoiceFetch = async () => ({ ok: false, status: 401, text: async () => 'unauthorized' });
  const app = buildApp({ voice: { apiKey: () => 'bad', fetch } });
  const response = await app.inject({ method: 'POST', url: '/voice/transcribe', headers: { 'content-type': 'application/octet-stream' }, payload: pcm });
  assert.equal(response.statusCode, 502);
  assert.equal(response.json().error, 'provider_failed');
});

test('missing key returns 503', async () => {
  const app = buildApp({ voice: { apiKey: () => undefined } });
  const response = await app.inject({ method: 'POST', url: '/voice/transcribe', headers: { 'content-type': 'application/octet-stream' }, payload: pcm });
  assert.equal(response.statusCode, 503);
});

test('speak returns one WAV from the streamed audio messages, voice by language', async () => {
  let seen: { url: string; body: { text: string; voice_id: string; output_format: string } } | undefined;
  const fetch: VoiceFetch = async (url, init) => {
    seen = { url, body: JSON.parse(String(init.body)) };
    const ndjson = [
      `{"type":"audio","audio":"${Buffer.from('RIFF').toString('base64')}"}`,
      `{"type":"audio","audio":"${Buffer.from('-wav').toString('base64')}"}`,
    ].join('\n');
    return { ok: true, status: 200, text: async () => ndjson };
  };
  const app = buildApp({ voice: { apiKey: () => 'test-key', fetch } });
  const response = await app.inject({ method: 'POST', url: '/voice/speak', payload: { text: 'Noch 4,2 km.', lang: 'en' } });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['content-type'], 'audio/wav');
  assert.equal(response.body, 'RIFF-wav');
  assert.match(seen!.url, /\/tts$/);
  assert.deepEqual(seen!.body, { text: 'Noch 4,2 km.', voice_id: 'vjFyp2BcCyTlUmYb', output_format: 'wav', only_audio: false });
});

test('speak without text is refused and a provider failure is 502', async () => {
  const failing: VoiceFetch = async () => ({ ok: false, status: 500, text: async () => '' });
  const app = buildApp({ voice: { apiKey: () => 'test-key', fetch: failing } });
  assert.equal((await app.inject({ method: 'POST', url: '/voice/speak', payload: { text: ' ' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/voice/speak', payload: { text: 'Hallo' } })).statusCode, 502);
});
