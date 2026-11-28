import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPack } from '../src/build.ts';
import { ageMs, freshnessOf } from '../src/freshness.ts';
import { ManifestError, OfflineRightsError, attributions, readPackManifest } from '../src/manifest.ts';

const text = (value: string) => new TextEncoder().encode(value);
const FIXTURE = {
  providerId: 'wander-fixture',
  providerName: 'Wander Beispieldaten',
  attribution: 'Synthetische Testdaten',
  license: 'Eigene synthetische Daten ohne Rechte Dritter',
  offlineUse: 'permitted' as const,
  termsUrl: null,
};
const TERRAIN = { ...FIXTURE, providerId: 'wander-synthetic-terrain', attribution: 'Gelände aus einer Formel erzeugt' };

function validPack() {
  return createPack({
    packId: 'pack-zermatt-schwarzsee',
    tourId: 'zermatt-schwarzsee',
    packVersion: 3,
    createdAt: '2026-10-09T18:10:00Z',
    files: [
      { path: 'tour.json', data: text('{}'), kind: 'tour', mediaType: 'application/json', permissions: [FIXTURE] },
      { path: 'tiles/dem/12/2135/1456.png', data: text('dem'), kind: 'terrain', mediaType: 'image/png', permissions: [TERRAIN] },
      { path: 'tiles/dem/12/2135/1457.png', data: text('dem2'), kind: 'terrain', mediaType: 'image/png', required: false, permissions: [TERRAIN] },
    ],
  });
}

test('createPack records size, hash, requirement and rights for every asset', async () => {
  const { manifest, files } = await validPack();
  assert.equal(manifest.schema, 'wander.pack-manifest');
  assert.equal(manifest.packVersion, 3);
  assert.equal(manifest.totalBytes, 2 + 3 + 4);
  const tour = manifest.assets.find((asset) => asset.path === 'tour.json');
  assert.equal(tour?.sha256, '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a');
  assert.equal(tour?.required, true);
  assert.equal(manifest.assets.find((asset) => asset.path.endsWith('1457.png'))?.required, false);
  assert.deepEqual([...files.keys()].sort(), manifest.assets.map((asset) => asset.path).sort());
  assert.deepEqual(attributions(manifest).map((source) => source.attribution), ['Gelände aus einer Formel erzeugt', 'Synthetische Testdaten']);
  assert.deepEqual(readPackManifest(JSON.parse(JSON.stringify(manifest))), manifest);
});

test('a pack cannot be built from a source whose offline rights are not confirmed', async () => {
  for (const offlineUse of ['unknown', 'prohibited'] as const) {
    await assert.rejects(
      createPack({
        packId: 'pack-zermatt',
        tourId: 'zermatt',
        packVersion: 1,
        createdAt: '2026-10-09T18:10:00Z',
        files: [
          { path: 'tour.json', data: text('{}'), kind: 'tour', mediaType: 'application/json', permissions: [FIXTURE] },
          { path: 'tiles/map/1.png', data: text('x'), kind: 'basemap', mediaType: 'image/png', permissions: [{ ...FIXTURE, offlineUse }] },
        ],
      }),
      (error: unknown) => error instanceof OfflineRightsError && error.paths[0] === 'tiles/map/1.png',
    );
  }
});

test('another schema version is reported as incompatible with the contract explanation, not as corrupt', async () => {
  const { manifest } = await validPack();
  assert.throws(
    () => readPackManifest({ ...manifest, schemaVersion: '2.1.0' }),
    (error: unknown) => error instanceof ManifestError && error.incompatible && /Bitte die App aktualisieren/.test(error.explanation ?? ''),
  );
  assert.throws(
    () => readPackManifest({ ...manifest, schema: 'something-else' }),
    (error: unknown) => error instanceof ManifestError && error.incompatible,
  );
});

test('unsafe paths, duplicates and wrong totals are refused by the contract', async () => {
  const { manifest } = await validPack();
  const refused = (document: unknown): string => {
    try {
      readPackManifest(document);
    } catch (error) {
      assert.ok(error instanceof ManifestError && !error.incompatible);
      return error.issues.join('; ');
    }
    return assert.fail('expected the manifest to be refused');
  };
  const [first, ...rest] = manifest.assets;
  for (const path of ['../secrets', '/etc/passwd', 'tiles//x.png', 'tiles/./x.png', 'a\\b', 'tiles/x.png?y']) {
    assert.match(refused({ ...manifest, assets: [{ ...first, path }, ...rest] }), /assets\.0\.path/, path);
  }
  assert.match(refused({ ...manifest, assets: [...manifest.assets, first], totalBytes: manifest.totalBytes + first!.bytes }), /Duplicate path/);
  assert.match(refused({ ...manifest, totalBytes: 1 }), /totalBytes/);
  assert.match(refused({ ...manifest, assets: rest.filter((asset) => asset.kind !== 'tour'), totalBytes: 7 }), /exactly one asset of kind "tour"/);
});

test('freshness follows the device clock', () => {
  const interval = { validFrom: '2026-10-10T04:00:00Z', validTo: '2026-10-10T10:00:00Z' };
  assert.equal(freshnessOf(interval, new Date('2026-10-10T03:59:59Z')), 'upcoming');
  assert.equal(freshnessOf(interval, new Date('2026-10-10T04:00:00Z')), 'current');
  assert.equal(freshnessOf(interval, new Date('2026-10-10T10:00:00Z')), 'current');
  assert.equal(freshnessOf(interval, new Date('2026-10-10T10:00:01Z')), 'stale');
  assert.equal(freshnessOf({ validTo: 'not a date' }, new Date()), 'unknown');
  assert.equal(freshnessOf({}, new Date()), 'unknown');
  assert.equal(ageMs('2026-10-10T04:00:00Z', new Date('2026-10-10T05:30:00Z')), 90 * 60 * 1000);
  assert.equal(ageMs(undefined, new Date()), undefined);
});
