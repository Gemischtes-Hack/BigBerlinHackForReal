import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPack } from './build.ts';
import type { BuiltPack, PackFile } from './build.ts';
import {
  deleteAllPacks,
  deletePack,
  discardTransfer,
  inspectPack,
  installPack,
  listLibrary,
  readAsset,
  recoverInterruptedTransfers,
  verifyPack,
} from './library.ts';
import type { InstallRequest } from './library.ts';
import { createMemoryDevice, openSession } from './memory.ts';
import { StorageFullError } from './ports.ts';
import type { FetchAsset } from './ports.ts';

const SOURCES = {
  fixture: { provider: 'Wander fixture', license: 'CC0-1.0', attribution: 'Synthetic test data', offlineUse: 'redistributable' as const },
};
const text = (value: string) => new TextEncoder().encode(value);
const read = (data: Uint8Array | undefined) => (data ? new TextDecoder().decode(data) : undefined);

function files(tourBody: string, tiles: Record<string, string>): PackFile[] {
  return [
    { path: 'tour.json', data: text(tourBody), mediaType: 'application/json', role: 'tour', source: 'fixture' },
    ...Object.entries(tiles).map(([name, body]): PackFile => ({
      path: `tiles/map/${name}.png`,
      data: text(body),
      mediaType: 'image/png',
      role: 'map',
      source: 'fixture',
    })),
  ];
}

function buildPack(tourId: string, tourBody: string, tiles: Record<string, string>): Promise<BuiltPack> {
  return createPack({ tourId, title: `Tour ${tourId}`, createdAt: '2026-07-17T18:00:00Z', sources: SOURCES, files: files(tourBody, tiles) });
}

/** A pack host. `fail` lets a test break individual requests. */
function host(pack: BuiltPack, fail: { manifest?: () => void; asset?: (path: string, served: number) => Uint8Array | void } = {}) {
  const fetched: string[] = [];
  const fetchAsset: FetchAsset = async (asset) => {
    const override = fail.asset?.(asset.path, fetched.length);
    fetched.push(asset.path);
    return override ?? pack.files.get(asset.path)!;
  };
  const request = (overrides: Partial<InstallRequest> = {}): InstallRequest => ({
    tourId: pack.manifest.tourId,
    origin: 'prepared',
    loadManifest: async () => {
      fail.manifest?.();
      return structuredClone(pack.manifest);
    },
    fetchAsset,
    ...overrides,
  });
  return { fetched, request };
}

const V1_TILES = { a: 'tile-a', b: 'tile-b', c: 'tile-c' };
const V2_TILES = { a: 'tile-a', b: 'tile-b-updated', d: 'tile-d' };

test('a saved tour reopens in a new session without its host', async () => {
  const device = createMemoryDevice();
  const pack = await buildPack('zermatt', 'tour v1', V1_TILES);
  const progress: number[] = [];

  const result = await installPack(openSession(device, 's1'), host(pack).request({ onProgress: (p) => progress.push(p.bytesDone) }));
  assert.equal(result.status, 'installed');
  assert.equal(result.entry.transfer, undefined);
  assert.equal(progress.at(-1), pack.manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0));

  // Relaunch: a new session over the same device storage, with nothing to fetch from.
  const relaunched = openSession(device, 's2');
  assert.deepEqual(await recoverInterruptedTransfers(relaunched), []);
  const { entry, health } = await inspectPack(relaunched, 'zermatt');
  assert.equal(health.state, 'complete');
  assert.equal(entry?.active?.manifest.version, pack.manifest.version);
  assert.equal(read((await readAsset(relaunched, 'zermatt', 'tour.json'))?.data), 'tour v1');
  assert.equal(read((await readAsset(relaunched, 'zermatt', 'tiles/map/c.png'))?.data), 'tile-c');
});

test('six prepared tours and a saved tour all reopen after a relaunch', async () => {
  const device = createMemoryDevice();
  const ids = ['tour-1', 'tour-2', 'tour-3', 'tour-4', 'tour-5', 'tour-6'];
  for (const id of ids) {
    const pack = await buildPack(id, `tour ${id}`, { shared: 'shared-tile', own: `tile-${id}` });
    assert.equal((await installPack(openSession(device, 's1'), host(pack).request())).status, 'installed');
  }
  const saved = await buildPack('my-saved-tour', 'saved by the user', { shared: 'shared-tile' });
  assert.equal((await installPack(openSession(device, 's1'), host(saved).request({ origin: 'saved' }))).status, 'installed');

  const relaunched = openSession(device, 's2');
  const library = await listLibrary(relaunched);
  assert.equal(library.length, 7);
  assert.equal(library.filter((entry) => entry.origin === 'saved').length, 1);
  for (const entry of library) {
    assert.equal((await inspectPack(relaunched, entry.tourId)).health.state, 'complete');
  }
  assert.equal(read((await readAsset(relaunched, 'tour-4', 'tiles/map/own.png'))?.data), 'tile-tour-4');
});

test('a refresh downloads only changed assets and removes the ones no longer needed', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
  await installPack(deps, host(v1).request());

  const update = host(v2);
  const result = await installPack(deps, update.request());
  assert.equal(result.status, 'installed');
  assert.equal(result.status === 'installed' && result.replacedVersion, v1.manifest.version);
  assert.deepEqual(update.fetched.sort(), ['tiles/map/b.png', 'tiles/map/d.png', 'tour.json']);
  assert.equal(read((await readAsset(deps, 'zermatt', 'tour.json'))?.data), 'tour v2');
  assert.equal(await readAsset(deps, 'zermatt', 'tiles/map/c.png'), undefined);
  assert.equal(device.assets.blobs.size, v2.manifest.assets.length);
});

test('requesting the installed version again fetches nothing', async () => {
  const deps = openSession(createMemoryDevice(), 's1');
  const pack = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(pack).request());
  const again = host(pack);
  const result = await installPack(deps, again.request());
  assert.equal(result.status, 'up-to-date');
  assert.equal(result.entry.transfer, undefined);
  assert.deepEqual(again.fetched, []);
});

test('while an update downloads, the previous pack is what opens', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
  await installPack(deps, host(v1).request());

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let reached!: () => void;
  const midDownload = new Promise<void>((resolve) => (reached = resolve));
  const slow = host(v2);
  const pending = installPack(deps, slow.request({
    fetchAsset: async (asset) => {
      reached();
      await gate;
      return v2.files.get(asset.path)!;
    },
  }));

  await midDownload;
  const during = await inspectPack(deps, 'zermatt');
  assert.equal(during.entry?.active?.manifest.version, v1.manifest.version);
  assert.equal(during.entry?.transfer?.state, 'downloading');
  assert.equal(during.health.state, 'complete');
  assert.equal(read((await readAsset(deps, 'zermatt', 'tour.json'))?.data), 'tour v1');

  release();
  assert.equal((await pending).status, 'installed');
  assert.equal(read((await readAsset(deps, 'zermatt', 'tour.json'))?.data), 'tour v2');
});

test('a download that loses the connection keeps the old pack, names the transfer and resumes', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
  await installPack(deps, host(v1).request());

  const flaky = host(v2, {
    asset: (path) => {
      if (path === 'tour.json') throw new TypeError('Load failed');
    },
  });
  const result = await installPack(deps, flaky.request());
  assert.equal(result.status, 'failed');
  assert.equal(result.status === 'failed' && result.reason, 'network');
  assert.equal(result.entry.transfer?.state, 'failed');
  assert.equal(result.entry.transfer?.failedAssetPath, 'tour.json');
  assert.equal(result.entry.transfer?.manifest?.version, v2.manifest.version);

  // The old version still opens, complete.
  const relaunched = openSession(device, 's2');
  const { entry, health } = await inspectPack(relaunched, 'zermatt');
  assert.equal(entry?.active?.manifest.version, v1.manifest.version);
  assert.equal(health.state, 'complete');
  assert.equal(read((await readAsset(relaunched, 'zermatt', 'tour.json'))?.data), 'tour v1');
  assert.equal(read((await readAsset(relaunched, 'zermatt', 'tiles/map/c.png'))?.data), 'tile-c');

  // Retry fetches only what the first attempt did not store.
  const retry = host(v2);
  const second = await installPack(relaunched, retry.request());
  assert.equal(second.status, 'installed');
  assert.ok(retry.fetched.includes('tour.json'));
  assert.ok(retry.fetched.length < 3, `expected a resumed download, fetched ${retry.fetched.join(', ')}`);
  assert.equal(second.entry.transfer, undefined);
});

test('a provider outage on the manifest leaves the old pack and reports the network', async () => {
  const deps = openSession(createMemoryDevice(), 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(v1).request());
  const down = host(v1, {
    manifest: () => {
      throw new Error('HTTP 503');
    },
  });
  const result = await installPack(deps, down.request());
  assert.equal(result.status === 'failed' && result.reason, 'network');
  assert.equal(result.entry.transfer?.manifest, undefined);
  assert.match(result.entry.transfer?.detail ?? '', /503/);
  assert.equal(result.entry.active?.manifest.version, v1.manifest.version);
  assert.deepEqual(down.fetched, []);
});

test('corrupt or truncated bytes are rejected and never stored', async () => {
  for (const tampered of [text('tour v2 tampered'), text('tour')]) {
    const device = createMemoryDevice();
    const deps = openSession(device, 's1');
    const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
    const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
    await installPack(deps, host(v1).request());
    const result = await installPack(deps, host(v2, { asset: (path) => (path === 'tour.json' ? tampered : undefined) }).request());
    assert.equal(result.status === 'failed' && result.reason, 'integrity');
    assert.equal(result.entry.transfer?.failedAssetPath, 'tour.json');
    assert.equal(read((await readAsset(deps, 'zermatt', 'tour.json'))?.data), 'tour v1');
    for (const blob of device.assets.blobs.values()) assert.notDeepEqual(blob, tampered);
  }
});

test('too little reported space stops the update before any download', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(v1).request());

  device.reportedQuotaBytes = device.assets.usageBytes + 10;
  const big = await buildPack('zermatt', 'tour v2', { a: 'tile-a', big: 'x'.repeat(4096) });
  const update = host(big);
  const result = await installPack(deps, update.request());
  assert.equal(result.status === 'failed' && result.reason, 'quota');
  assert.deepEqual(update.fetched, []);
  assert.equal(result.entry.transfer?.availableBytes, 10);
  assert.equal(result.entry.active?.manifest.version, v1.manifest.version);
  assert.equal((await inspectPack(deps, 'zermatt')).health.state, 'complete');
});

test('storage exhausted mid-download keeps the old pack and frees the partial download', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(v1).request());
  const usedByV1 = device.assets.usageBytes;

  // The platform reports no figures (older Safari), so only the failed write reveals the limit.
  device.assets.capacityBytes = usedByV1 + 40;
  const big = await buildPack('zermatt', 'tour v2', { a: 'tile-a', e: 'tile-e', big: 'x'.repeat(4096) });
  const result = await installPack(deps, host(big).request());
  assert.equal(result.status === 'failed' && result.reason, 'quota');
  assert.equal(result.entry.transfer?.failedAssetPath, 'tiles/map/big.png');
  assert.equal(result.entry.active?.manifest.version, v1.manifest.version);
  assert.equal((await inspectPack(deps, 'zermatt')).health.state, 'complete');
  assert.equal(device.assets.usageBytes, usedByV1, 'partial download is released when space is the problem');
});

test('a manifest with an unknown schema or missing rights is refused', async () => {
  const deps = openSession(createMemoryDevice(), 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(v1).request());

  const future = await installPack(deps, host(v1).request({ loadManifest: async () => ({ ...v1.manifest, schema: 'wander.pack/9' }) }));
  assert.equal(future.status === 'failed' && future.reason, 'invalid-manifest');
  assert.match(future.entry.transfer?.detail ?? '', /unsupported schema/);

  const noRights = structuredClone(v1.manifest) as unknown as { sources: Record<string, { offlineUse: string }> };
  noRights.sources.fixture!.offlineUse = 'unknown';
  const refused = await installPack(deps, host(v1).request({ loadManifest: async () => noRights }));
  assert.equal(refused.status === 'failed' && refused.reason, 'invalid-manifest');

  const wrongTour = await installPack(deps, host(v1).request({ loadManifest: async () => ({ ...v1.manifest, tourId: 'other' }) }));
  assert.equal(wrongTour.status === 'failed' && wrongTour.reason, 'invalid-manifest');
  assert.equal(wrongTour.entry.active?.manifest.version, v1.manifest.version);
});

test('a download cut off by closing the app is named on the next launch', async () => {
  const device = createMemoryDevice();
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
  await installPack(openSession(device, 's1'), host(v1).request());

  // Session s1 starts the update and is killed: its promise never settles.
  let reached!: () => void;
  const midDownload = new Promise<void>((resolve) => (reached = resolve));
  void installPack(openSession(device, 's1'), host(v2).request({
    fetchAsset: () => {
      reached();
      return new Promise<never>(() => undefined);
    },
  }));
  await midDownload;

  // The killed session held the lock in its own process; the new process starts with a free one.
  const relaunched = { ...openSession(device, 's2'), lock: createMemoryDevice().lock };
  assert.deepEqual(await recoverInterruptedTransfers(relaunched), ['zermatt']);
  const { entry, health } = await inspectPack(relaunched, 'zermatt');
  assert.equal(entry?.transfer?.state, 'failed');
  assert.equal(entry?.transfer?.reason, 'interrupted');
  assert.equal(entry?.transfer?.manifest?.version, v2.manifest.version);
  assert.equal(entry?.active?.manifest.version, v1.manifest.version);
  assert.equal(health.state, 'complete');
});

test('cancelling a download is recorded as aborted', async () => {
  const deps = openSession(createMemoryDevice(), 's1');
  const pack = await buildPack('zermatt', 'tour v1', V1_TILES);
  const controller = new AbortController();
  const result = await installPack(deps, host(pack).request({
    signal: controller.signal,
    fetchAsset: async (_asset, _manifest, signal) => {
      controller.abort();
      signal?.throwIfAborted();
      return new Uint8Array();
    },
  }));
  assert.equal(result.status === 'failed' && result.reason, 'aborted');
  assert.equal(result.entry.active, undefined);
});

test('a first download that fails leaves a named transfer and nothing to open; discarding clears it', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const pack = await buildPack('zermatt', 'tour v1', V1_TILES);
  const result = await installPack(deps, host(pack, {
    asset: (path) => {
      if (path === 'tiles/map/c.png') throw new TypeError('Load failed');
    },
  }).request());
  assert.equal(result.status, 'failed');
  assert.equal((await inspectPack(deps, 'zermatt')).health.state, 'absent');
  assert.equal(await readAsset(deps, 'zermatt', 'tour.json'), undefined);
  assert.ok(device.assets.blobs.size > 0, 'staged assets wait for a retry');

  await discardTransfer(deps, 'zermatt');
  assert.deepEqual(await listLibrary(deps), []);
  assert.equal(device.assets.blobs.size, 0);
});

test('deleting a tour frees its bytes and keeps bytes shared with another tour', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const one = await buildPack('tour-1', 'one', { shared: 'shared-tile', own: 'only-one' });
  const two = await buildPack('tour-2', 'two', { shared: 'shared-tile', own: 'only-two' });
  await installPack(deps, host(one).request());
  await installPack(deps, host(two).request());
  assert.equal(device.assets.blobs.size, 5);

  await deletePack(deps, 'tour-1');
  assert.equal((await inspectPack(deps, 'tour-1')).health.state, 'absent');
  assert.equal((await inspectPack(deps, 'tour-2')).health.state, 'complete');
  assert.equal(device.assets.blobs.size, 3);

  await deleteAllPacks(deps);
  assert.deepEqual(await listLibrary(deps), []);
  assert.equal(device.assets.blobs.size, 0);
});

test('verification finds damaged bytes, and saving the same version again repairs the pack', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const pack = await buildPack('zermatt', 'tour v1', V1_TILES);
  await installPack(deps, host(pack).request());
  assert.deepEqual(await verifyPack(deps, 'zermatt'), {
    ok: true,
    missing: [],
    corrupt: [],
    checkedBytes: pack.manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0),
  });

  const tile = pack.manifest.assets.find((asset) => asset.path === 'tiles/map/b.png')!;
  const evicted = pack.manifest.assets.find((asset) => asset.path === 'tiles/map/c.png')!;
  device.assets.blobs.set(tile.sha256, text('bit rot'));
  device.assets.blobs.delete(evicted.sha256);

  const report = await verifyPack(deps, 'zermatt');
  assert.equal(report?.ok, false);
  assert.deepEqual(report?.corrupt, ['tiles/map/b.png']);
  assert.deepEqual(report?.missing, ['tiles/map/c.png']);
  const damaged = await inspectPack(deps, 'zermatt');
  assert.equal(damaged.health.state, 'damaged');
  assert.deepEqual(damaged.health.missing.sort(), ['tiles/map/b.png', 'tiles/map/c.png']);

  const repair = host(pack);
  assert.equal((await installPack(deps, repair.request())).status, 'installed');
  assert.deepEqual(repair.fetched.sort(), ['tiles/map/b.png', 'tiles/map/c.png']);
  assert.equal((await verifyPack(deps, 'zermatt'))?.ok, true);
});

test('a device too full to record the failure still reports it, and the old pack opens', async () => {
  const device = createMemoryDevice();
  const deps = openSession(device, 's1');
  const v1 = await buildPack('zermatt', 'tour v1', V1_TILES);
  const v2 = await buildPack('zermatt', 'tour v2', V2_TILES);
  await installPack(deps, host(v1).request());

  const update = device.library.update.bind(device.library);
  device.library.update = async () => {
    throw new StorageFullError();
  };
  const result = await installPack(deps, host(v2).request());
  assert.equal(result.status === 'failed' && result.reason, 'quota');
  assert.equal(result.entry.transfer?.state, 'failed');
  assert.equal(result.entry.active?.manifest.version, v1.manifest.version);

  device.library.update = update;
  assert.equal((await inspectPack(deps, 'zermatt')).health.state, 'complete');
  assert.equal(read((await readAsset(deps, 'zermatt', 'tour.json'))?.data), 'tour v1');
});
