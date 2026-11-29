import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timedFetch } from '../src/planning/timings.ts';

test('planning timings add up the calls per provider, slowest first, and count failures', async () => {
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const timing = timedFetch(async (url) => {
    if (url.includes('gemini')) await wait(30);
    return new Response('{}', { status: url.includes('overpass') ? 504 : 200 });
  });
  await timing.fetch('https://gemini.example/a');
  await timing.fetch('https://gemini.example/b');
  await timing.fetch('https://overpass.example/api');
  const line = timing.summary(1234);
  assert.match(line, /^1\.2 s gesamt · gemini\.example 2× 0\.\d s \(max 0\.\d s\) · overpass\.example 1× 0\.0 s \(max 0\.0 s, 1 fehlgeschlagen\)$/);
});
