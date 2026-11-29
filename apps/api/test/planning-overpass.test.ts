import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configFromEnv, findLodging } from '../src/planning/providers.ts';

test('huts come from the next Overpass server when the first one is slow or fails', async () => {
  const cfg = configFromEnv({});
  const hut = { elements: [{ type: 'node', lat: 46.0, lon: 7.7, tags: { tourism: 'alpine_hut', name: 'Testhütte' } }] };
  const asked: string[] = [];
  const hang = (init?: { signal?: AbortSignal | null }) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  const slowFirst = async (url: string, init?: { signal?: AbortSignal | null }) => {
    asked.push(new URL(url).host);
    return url === cfg.overpassUrl ? hang(init) : new Response(JSON.stringify(hut));
  };
  const started = Date.now();
  const found = await findLodging(cfg, slowFirst as never, { lat: 47.1, lon: 11.3 }, 5, AbortSignal.timeout(20_000));
  assert.equal(found[0]?.name, 'Testhütte');
  assert.ok(Date.now() - started < 10_000);
  assert.deepEqual(asked, ['overpass-api.de', 'maps.mail.ru']);

  asked.length = 0;
  const failingFirst = async (url: string) => {
    asked.push(new URL(url).host);
    return url === cfg.overpassUrl ? new Response('busy', { status: 504 }) : new Response(JSON.stringify(hut));
  };
  const quick = Date.now();
  await findLodging(cfg, failingFirst as never, { lat: 46.0, lon: 7.7 }, 5, AbortSignal.timeout(20_000));
  assert.ok(Date.now() - quick < 1000, 'a failed server hands over at once');
  assert.deepEqual(asked, ['overpass-api.de', 'overpass.osm.ch']);
});
