import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';

// Replays recorded SLF, ALBINA and Overpass responses (apps/api/recorded/regional).
const app = buildApp({ fetch: async () => { throw new Error('offline'); } });

const get = async (preset: string, source = 'recorded') => (await app.inject({ url: `/regional/${preset}?source=${source}` })).json();

test('Tyrol is covered by ALBINA in Vienna time and crosses the Schaufelferner', async () => {
  const body = await get('stubai');
  const [coverage] = body.avalanche.coverage;
  assert.equal(coverage.status, 'geprüft');
  assert.equal(coverage.providerId, 'albina');
  assert.match(coverage.validLocal, /\(Europe\/Vienna\)$/);
  assert.ok(body.glaciers.intervals.some((g: { name: string }) => g.name === 'Schaufelferner'));
  assert.ok(body.huts.cards.some((h: { name: string; opening: { status: string } }) => h.name === 'Dresdner Hütte' && h.opening.status === 'unbekannt'));
});

test('Zermatt example is covered by SLF in Zurich time', async () => {
  const body = await get('example');
  assert.ok(body.avalanche.coverage.every((c: { providerId: string; timeZone: string }) => c.providerId === 'slf' && c.timeZone === 'Europe/Zurich'));
});

test('Mont Blanc and Berlin show nicht geprüft with source and Stand', async () => {
  for (const preset of ['montblanc', 'berlin']) {
    const body = await get(preset);
    assert.ok(body.avalanche.coverage.every((c: { status: string }) => c.status === 'nicht geprüft'), preset);
    assert.match(body.avalanche.coverage[0].sourceUrl, /slf\.ch.*avalanche\.report/);
    assert.match(body.avalanche.coverage[0].validLocal, /^Stand /);
  }
  assert.ok((await get('montblanc')).glaciers.intervals.some((g: { name: string }) => g.name === 'Mer de Glace'));
});

test('auto falls back to the recording when every source is offline', async () => {
  const body = await get('stubai', 'auto');
  assert.equal(body.source, 'recorded');
  assert.match(body.fallbackReason, /Aufzeichnung/);
});

test('live with every source offline keeps the layers as nicht geprüft', async () => {
  const body = await get('stubai', 'live');
  assert.equal(body.source, 'live');
  assert.ok(body.avalanche.providers.every((p: { status: string }) => p.status === 'unavailable'));
  assert.equal(body.avalanche.coverage[0].status, 'nicht geprüft');
  assert.equal(body.glaciers.status, 'nicht geprüft');
  assert.deepEqual(body.huts.cards, []);
});
