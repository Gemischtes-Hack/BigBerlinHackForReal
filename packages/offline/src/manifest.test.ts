import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPack } from './build.ts';
import { ageMs, freshnessOf } from './freshness.ts';
import { ManifestError, PACK_SCHEMA, attributions, parsePackManifest } from './manifest.ts';

const text = (value: string) => new TextEncoder().encode(value);
const SOURCES = {
  fixture: { provider: 'Wander fixture', license: 'CC0-1.0', attribution: 'Synthetic test data', offlineUse: 'redistributable' as const },
  unused: { provider: 'Unused', license: 'CC0-1.0', attribution: 'Not shown', offlineUse: 'cache-permitted' as const },
};

async function validManifest() {
  const { manifest } = await createPack({
    tourId: 'zermatt-schwarzsee',
    title: 'Zermatt → Schwarzsee',
    createdAt: '2026-07-17T18:00:00Z',
    sources: SOURCES,
    files: [
      { path: 'tour.json', data: text('{}'), mediaType: 'application/json', role: 'tour', source: 'fixture' },
      { path: 'tiles/dem/12/2135/1456.png', data: text('dem'), mediaType: 'image/png', role: 'terrain', source: 'fixture' },
    ],
  });
  return manifest;
}

function issuesOf(document: unknown): string {
  try {
    parsePackManifest(document);
  } catch (error) {
    assert.ok(error instanceof ManifestError);
    return error.issues.join('; ');
  }
  return assert.fail('expected the manifest to be refused');
}

test('createPack records size, hash and rights for every asset and derives a stable version', async () => {
  const manifest = await validManifest();
  assert.equal(manifest.schema, PACK_SCHEMA);
  assert.equal(manifest.assets.find((asset) => asset.path === 'tour.json')?.bytes, 2);
  assert.equal(
    manifest.assets.find((asset) => asset.path === 'tour.json')?.sha256,
    '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
  );
  assert.equal((await validManifest()).version, manifest.version);
  assert.deepEqual(attributions(manifest).map((source) => source.provider), ['Wander fixture']);
  assert.deepEqual(parsePackManifest(JSON.parse(JSON.stringify(manifest))), manifest);
});

test('createPack refuses a source whose offline rights are not stated', async () => {
  await assert.rejects(
    createPack({
      tourId: 'zermatt',
      title: 'Zermatt',
      createdAt: '2026-07-17T18:00:00Z',
      sources: { tiles: { provider: 'Some tiles', license: 'unknown', attribution: '© Someone', offlineUse: 'unknown' as never } },
      files: [{ path: 'tour.json', data: text('{}'), mediaType: 'application/json', role: 'tour', source: 'tiles' }],
    }),
    /offline rights are not stated/,
  );
});

test('an unsupported schema is reported as incompatible, not as corrupt', async () => {
  const manifest = await validManifest();
  assert.throws(
    () => parsePackManifest({ ...manifest, schema: 'wander.pack/2' }),
    (error: unknown) => error instanceof ManifestError && error.incompatible && /unsupported schema "wander.pack\/2"/.test(error.message),
  );
});

test('unsafe paths, duplicates and malformed fields are refused', async () => {
  const manifest = await validManifest();
  const tour = manifest.assets.find((asset) => asset.role === 'tour')!;
  const terrain = manifest.assets.find((asset) => asset.role === 'terrain')!;
  const withAsset = (patch: Record<string, unknown>) => ({ ...manifest, assets: [tour, { ...terrain, ...patch }] });

  for (const path of ['../secrets', '/etc/passwd', 'tiles//x.png', 'tiles/./x.png', 'a\\b', 'tiles/x.png?y', '']) {
    assert.match(issuesOf(withAsset({ path })), /safe relative path/, path);
  }
  assert.match(issuesOf({ ...manifest, assets: [...manifest.assets, manifest.assets[0]] }), /duplicate path/);
  assert.match(issuesOf(withAsset({ sha256: 'ABC' })), /sha256/);
  assert.match(issuesOf(withAsset({ bytes: -1 })), /bytes/);
  assert.match(issuesOf(withAsset({ bytes: 1.5 })), /bytes/);
  assert.match(issuesOf(withAsset({ source: 'nowhere' })), /not declared/);
  assert.match(issuesOf(withAsset({ role: 'tour' })), /exactly one asset with role "tour"/);
  assert.match(issuesOf({ ...manifest, tourId: 'Zermatt Schwarzsee' }), /tourId/);
  assert.match(issuesOf({ ...manifest, createdAt: '2026-07-17 18:00' }), /createdAt/);
  assert.match(issuesOf({ ...manifest, assets: [] }), /assets is empty/);
  assert.match(issuesOf(null), /not an object/);
});

test('freshness follows the device clock', () => {
  const interval = { validFrom: '2026-07-18T04:00:00Z', validTo: '2026-07-18T10:00:00Z' };
  assert.equal(freshnessOf(interval, new Date('2026-07-18T03:59:59Z')), 'upcoming');
  assert.equal(freshnessOf(interval, new Date('2026-07-18T04:00:00Z')), 'current');
  assert.equal(freshnessOf(interval, new Date('2026-07-18T10:00:00Z')), 'current');
  assert.equal(freshnessOf(interval, new Date('2026-07-18T10:00:01Z')), 'stale');
  assert.equal(freshnessOf({ validTo: 'not a date' }, new Date()), 'unknown');
  assert.equal(freshnessOf({}, new Date()), 'unknown');
  assert.equal(ageMs('2026-07-18T04:00:00Z', new Date('2026-07-18T05:30:00Z')), 90 * 60 * 1000);
  assert.equal(ageMs(undefined, new Date()), undefined);
});
