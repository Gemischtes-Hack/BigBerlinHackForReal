/**
 * Local tour library: staged downloads, atomic activation, integrity checks,
 * deletion. Portable; all device access goes through the ports.
 *
 * Invariant: `entry.active` always describes a pack whose assets were all
 * verified when it was activated. A download never touches it. Asset bytes are
 * content-addressed, so staging a new version only adds files; the single
 * library write at the end is the switch.
 */
import { sha256Hex } from './hash.ts';
import { ManifestError, OfflineRightsError, findAsset, isSameOrOlder, readPackManifest } from './manifest.ts';
import type { PackAsset, PackManifest } from './manifest.ts';
import { StorageFullError } from './ports.ts';
import type { FetchAsset, LibraryEntry, OfflineDeps, PackOrigin, Transfer, TransferReason } from './ports.ts';

const DOWNLOAD_CONCURRENCY = 4;
/** Space kept free beyond the bytes of a download, for storage bookkeeping. */
const QUOTA_RESERVE_BYTES = 512 * 1024;
const QUOTA_RESERVE_RATIO = 0.1;

export interface InstallRequest {
  tourId: string;
  /** Title for the library row, from the catalog or the planner. */
  title: string;
  origin: PackOrigin;
  /** Returns the untrusted manifest document. */
  loadManifest: (signal?: AbortSignal) => Promise<unknown>;
  fetchAsset: FetchAsset;
  signal?: AbortSignal;
  onProgress?: (progress: { bytesDone: number; bytesTotal: number }) => void;
}

export type InstallResult =
  | { status: 'installed'; entry: LibraryEntry; replacedVersion?: number }
  | { status: 'up-to-date'; entry: LibraryEntry }
  | { status: 'failed'; reason: TransferReason; entry: LibraryEntry };

export interface PackHealth {
  /** "damaged" means a required asset of the active pack is no longer on the device. */
  state: 'complete' | 'damaged' | 'absent';
  /** Required paths whose bytes are missing. */
  missing: string[];
  /** Optional paths whose bytes are missing; the pack still opens. */
  missingOptional: string[];
}

export interface VerifyReport {
  ok: boolean;
  missing: string[];
  corrupt: string[];
  checkedBytes: number;
}

class TransferFailure extends Error {
  readonly reason: TransferReason;
  readonly assetPath: string | undefined;
  readonly availableBytes: number | undefined;

  constructor(reason: TransferReason, detail: string, extra: { assetPath?: string; availableBytes?: number; cause?: unknown } = {}) {
    super(detail, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'TransferFailure';
    this.reason = reason;
    this.assetPath = extra.assetPath;
    this.availableBytes = extra.availableBytes;
  }
}

function iso(date: Date): string {
  return date.toISOString();
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

/** Partial downloads stay on the device for a retry unless space is the problem. */
function retainsPartialAssets(transfer: Transfer): boolean {
  if (transfer.state === 'downloading') return true;
  return transfer.reason !== 'quota' && transfer.reason !== 'storage';
}

function referencedHashes(entries: LibraryEntry[]): Set<string> {
  const hashes = new Set<string>();
  for (const entry of entries) {
    for (const asset of entry.active?.manifest.assets ?? []) hashes.add(asset.sha256);
    if (entry.transfer?.manifest && retainsPartialAssets(entry.transfer)) {
      for (const asset of entry.transfer.manifest.assets) hashes.add(asset.sha256);
    }
  }
  return hashes;
}

async function sweep(deps: OfflineDeps): Promise<number> {
  const referenced = referencedHashes(await deps.library.list());
  let removed = 0;
  for (const hash of await deps.assets.keys()) {
    if (referenced.has(hash)) continue;
    await deps.assets.delete(hash);
    removed += 1;
  }
  return removed;
}

async function sweepQuietly(deps: OfflineDeps): Promise<void> {
  try {
    await sweep(deps);
  } catch {
    // Unreferenced bytes are reclaimed by the next sweep; the library state is already correct.
  }
}

async function missingPaths(deps: OfflineDeps, manifest: PackManifest): Promise<{ required: string[]; optional: string[] }> {
  const present = new Set(await deps.assets.keys());
  const absent = manifest.assets.filter((asset) => !present.has(asset.sha256));
  return {
    required: absent.filter((asset) => asset.required).map((asset) => asset.path),
    optional: absent.filter((asset) => !asset.required).map((asset) => asset.path),
  };
}

async function downloadAsset(
  deps: OfflineDeps,
  request: InstallRequest,
  manifest: PackManifest,
  asset: PackAsset,
  signal: AbortSignal,
): Promise<void> {
  let data: Uint8Array;
  try {
    data = await request.fetchAsset(asset, manifest, signal);
  } catch (error) {
    if (isAbort(error, signal)) throw error;
    throw new TransferFailure('network', describe(error), { assetPath: asset.path, cause: error });
  }
  if (data.byteLength !== asset.bytes) {
    throw new TransferFailure('integrity', `expected ${asset.bytes} bytes, received ${data.byteLength}`, { assetPath: asset.path });
  }
  const actual = await sha256Hex(data);
  if (actual !== asset.sha256) {
    throw new TransferFailure('integrity', `SHA-256 mismatch, received ${actual}`, { assetPath: asset.path });
  }
  try {
    await deps.assets.put(asset.sha256, data, asset.mediaType);
  } catch (error) {
    const reason: TransferReason = error instanceof StorageFullError ? 'quota' : 'storage';
    throw new TransferFailure(reason, describe(error), { assetPath: asset.path, cause: error });
  }
}

async function runInstall(deps: OfflineDeps, request: InstallRequest): Promise<InstallResult> {
  const { tourId } = request;
  const startedAt = iso(deps.now());
  let transfer: Transfer = { sessionId: deps.sessionId, state: 'downloading', startedAt, updatedAt: startedAt, bytesDone: 0 };

  const saveTransfer = (next: Transfer) => {
    transfer = next;
    return deps.library.update(tourId, (current) => ({
      ...(current ?? { tourId, title: request.title, origin: request.origin }),
      transfer: next,
    }));
  };

  const internal = new AbortController();
  const onExternalAbort = () => internal.abort(request.signal?.reason);
  request.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    await saveTransfer(transfer);
    request.signal?.throwIfAborted();

    let raw: unknown;
    try {
      raw = await request.loadManifest(internal.signal);
    } catch (error) {
      if (isAbort(error, request.signal)) throw error;
      throw new TransferFailure('network', describe(error), { cause: error });
    }
    const manifest = readPackManifest(raw);
    if (manifest.tourId !== tourId) {
      throw new ManifestError([`manifest belongs to ${manifest.tourId}, expected ${tourId}`]);
    }

    // The same pack version, or an older one, never replaces what is on the device, unless files went missing.
    const before = await deps.library.get(tourId);
    const lacking = before?.active ? await missingPaths(deps, before.active.manifest) : undefined;
    if (before?.active && lacking && isSameOrOlder(manifest, before.active.manifest) && lacking.required.length + lacking.optional.length === 0) {
      const entry = await deps.library.update(tourId, (current) => {
        if (!current) return undefined;
        const { transfer: _finished, ...rest } = current;
        return rest;
      });
      return { status: 'up-to-date', entry: entry ?? before };
    }

    // Record the manifest before fetching, so the sweep keeps staged bytes and
    // an interrupted transfer can be named and resumed.
    const bytesTotal = manifest.totalBytes;
    await saveTransfer({ ...transfer, manifest, bytesTotal, updatedAt: iso(deps.now()) });

    const present = new Set(await deps.assets.keys());
    const pending = new Map<string, PackAsset>();
    for (const asset of manifest.assets) {
      if (!present.has(asset.sha256) && !pending.has(asset.sha256)) pending.set(asset.sha256, asset);
    }
    // Paths that share bytes are fetched once; the others count as done from the start.
    const requiredBytes = [...pending.values()].reduce((sum, asset) => sum + asset.bytes, 0);
    let bytesDone = bytesTotal - requiredBytes;

    const estimate = await deps.quota.estimate();
    if (estimate) {
      const availableBytes = Math.max(0, estimate.quotaBytes - estimate.usageBytes);
      const neededBytes = requiredBytes + Math.max(QUOTA_RESERVE_BYTES, Math.ceil(requiredBytes * QUOTA_RESERVE_RATIO));
      transfer = { ...transfer, availableBytes };
      if (requiredBytes > 0 && availableBytes < neededBytes) {
        throw new TransferFailure('quota', `needs ${neededBytes} bytes, device reports ${availableBytes} available`, { availableBytes });
      }
    }

    request.onProgress?.({ bytesDone, bytesTotal });
    let persistedBytes = bytesDone;
    const queue = [...pending.values()];
    const worker = async () => {
      for (let asset = queue.shift(); asset; asset = queue.shift()) {
        internal.signal.throwIfAborted();
        try {
          await downloadAsset(deps, request, manifest, asset, internal.signal);
        } catch (error) {
          // A pack without an optional asset still becomes active; the gap is recorded.
          const optional = manifest.assets.filter((other) => other.sha256 === asset.sha256).every((other) => !other.required);
          if (!optional || isAbort(error, internal.signal)) throw error;
          continue;
        }
        bytesDone += asset.bytes;
        request.onProgress?.({ bytesDone, bytesTotal });
        if (bytesDone - persistedBytes >= bytesTotal / 10) {
          persistedBytes = bytesDone;
          await saveTransfer({ ...transfer, bytesDone, updatedAt: iso(deps.now()) });
        }
      }
    };
    const workers = Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, queue.length) }, () =>
      worker().catch((error: unknown) => {
        internal.abort(error);
        throw error;
      }),
    );
    const settled = await Promise.allSettled(workers);
    const firstFailure = settled.find((result) => result.status === 'rejected');
    if (firstFailure) {
      transfer = { ...transfer, bytesDone };
      // Prefer the original cause over the aborts it triggered in sibling workers.
      throw internal.signal.reason ?? firstFailure.reason;
    }
    request.signal?.throwIfAborted();

    const stillMissing = await missingPaths(deps, manifest);
    if (stillMissing.required.length > 0) {
      throw new TransferFailure('storage', `${stillMissing.required.length} staged assets are missing after download`, {
        assetPath: stillMissing.required[0]!,
      });
    }

    // The switch: one atomic write replaces the active manifest.
    const installedAt = iso(deps.now());
    const entry = (await deps.library.update(tourId, (current) => ({
      tourId,
      title: request.title,
      origin: current?.origin ?? request.origin,
      active: { manifest, skipped: stillMissing.optional, installedAt, verifiedAt: installedAt },
    })))!;
    await sweepQuietly(deps);
    const replacedVersion = before?.active?.manifest.packVersion;
    return replacedVersion === undefined ? { status: 'installed', entry } : { status: 'installed', entry, replacedVersion };
  } catch (error) {
    let reason: TransferReason;
    let failedAssetPath: string | undefined;
    let explanation: string | undefined;
    if (error instanceof TransferFailure) {
      reason = error.reason;
      failedAssetPath = error.assetPath;
    } else if (error instanceof ManifestError) {
      reason = 'invalid-manifest';
      explanation = error.explanation;
    } else if (error instanceof OfflineRightsError) {
      reason = 'rights';
      failedAssetPath = error.paths[0];
    } else if (error instanceof StorageFullError) {
      reason = 'quota';
    } else if (isAbort(error, request.signal)) {
      reason = 'aborted';
    } else {
      reason = 'storage';
    }
    const failed: Transfer = {
      ...transfer,
      state: 'failed',
      reason,
      detail: describe(error),
      updatedAt: iso(deps.now()),
      ...(failedAssetPath === undefined ? {} : { failedAssetPath }),
      ...(explanation === undefined ? {} : { explanation }),
    };
    // When space is the problem, release the partial download first so the record of the failure fits.
    if (!retainsPartialAssets(failed)) {
      transfer = failed;
      await deps.library.update(tourId, (current) => (current?.transfer ? { ...current, transfer: { ...current.transfer, state: 'failed', reason } } : current)).catch(() => undefined);
      await sweepQuietly(deps);
    }
    try {
      await saveTransfer(failed);
    } catch {
      // A full device may refuse even this record. The caller still receives it below; a record left
      // as "downloading" is named by recoverInterruptedTransfers on the next launch.
    }
    await sweepQuietly(deps);
    const stored = await deps.library.get(tourId).catch(() => undefined);
    return { status: 'failed', reason, entry: { ...(stored ?? { tourId, title: request.title, origin: request.origin }), transfer: failed } };
  } finally {
    request.signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Downloads a pack beside the active one and activates it once every asset is
 * verified. On any failure the active pack is untouched and the entry carries
 * a failed transfer that names the reason.
 */
export function installPack(deps: OfflineDeps, request: InstallRequest): Promise<InstallResult> {
  return deps.lock(() => runInstall(deps, request));
}

/**
 * Call on launch. A transfer still marked as downloading belongs to a session
 * that was closed or suspended; mark it so the library can name it.
 */
export function recoverInterruptedTransfers(deps: OfflineDeps): Promise<string[]> {
  return deps.lock(async () => {
    const recovered: string[] = [];
    for (const entry of await deps.library.list()) {
      if (entry.transfer?.state !== 'downloading' || entry.transfer.sessionId === deps.sessionId) continue;
      await deps.library.update(entry.tourId, (current) => {
        if (current?.transfer?.state !== 'downloading') return current;
        return {
          ...current,
          transfer: { ...current.transfer, state: 'failed', reason: 'interrupted', updatedAt: iso(deps.now()) },
        };
      });
      recovered.push(entry.tourId);
    }
    return recovered;
  });
}

/** Drops an incomplete transfer and its staged bytes. The active pack stays. */
export function discardTransfer(deps: OfflineDeps, tourId: string): Promise<void> {
  return deps.lock(async () => {
    await deps.library.update(tourId, (current) => {
      if (!current?.active) return undefined;
      const { transfer: _dropped, ...rest } = current;
      return rest;
    });
    await sweep(deps);
  });
}

/** Removes a tour and every byte no other tour needs. */
export function deletePack(deps: OfflineDeps, tourId: string): Promise<void> {
  return deps.lock(async () => {
    await deps.library.update(tourId, () => undefined);
    await sweep(deps);
  });
}

/** Removes all downloaded tours, including bytes left behind by earlier failures. */
export function deleteAllPacks(deps: OfflineDeps): Promise<void> {
  return deps.lock(async () => {
    for (const entry of await deps.library.list()) await deps.library.update(entry.tourId, () => undefined);
    for (const hash of await deps.assets.keys()) await deps.assets.delete(hash);
  });
}

export function collectGarbage(deps: OfflineDeps): Promise<number> {
  return deps.lock(() => sweep(deps));
}

export async function listLibrary(deps: OfflineDeps): Promise<LibraryEntry[]> {
  const entries = await deps.library.list();
  return entries.sort((a, b) => a.title.localeCompare(b.title, 'de') || a.tourId.localeCompare(b.tourId));
}

/** Cheap presence check for a launch or a library row. Does not re-hash. */
export async function inspectPack(deps: OfflineDeps, tourId: string): Promise<{ entry: LibraryEntry | undefined; health: PackHealth }> {
  const entry = await deps.library.get(tourId);
  if (!entry?.active) return { entry, health: { state: 'absent', missing: [], missingOptional: [] } };
  const missing = await missingPaths(deps, entry.active.manifest);
  return {
    entry,
    health: { state: missing.required.length === 0 ? 'complete' : 'damaged', missing: missing.required, missingOptional: missing.optional },
  };
}

/** Reads one asset of the active pack. */
export async function readAsset(
  deps: OfflineDeps,
  tourId: string,
  path: string,
): Promise<{ asset: PackAsset; data: Uint8Array } | undefined> {
  const entry = await deps.library.get(tourId);
  const asset = entry?.active ? findAsset(entry.active.manifest, path) : undefined;
  if (!asset) return undefined;
  const data = await deps.assets.get(asset.sha256);
  return data ? { asset, data } : undefined;
}

/**
 * Re-hashes every asset of the active pack. Corrupt bytes are removed so that
 * saving the same version again repairs the pack.
 */
export function verifyPack(deps: OfflineDeps, tourId: string): Promise<VerifyReport | undefined> {
  return deps.lock(async () => {
    const entry = await deps.library.get(tourId);
    if (!entry?.active) return undefined;
    const report: VerifyReport = { ok: true, missing: [], corrupt: [], checkedBytes: 0 };
    const verdicts = new Map<string, 'ok' | 'missing' | 'corrupt'>();
    for (const asset of entry.active.manifest.assets) {
      let verdict = verdicts.get(asset.sha256);
      if (!verdict) {
        const data = await deps.assets.get(asset.sha256);
        if (!data) verdict = 'missing';
        else if (data.byteLength !== asset.bytes || (await sha256Hex(data)) !== asset.sha256) verdict = 'corrupt';
        else verdict = 'ok';
        verdicts.set(asset.sha256, verdict);
        if (verdict === 'corrupt') await deps.assets.delete(asset.sha256);
      }
      if (verdict === 'ok') report.checkedBytes += asset.bytes;
      else report[verdict].push(asset.path);
    }
    report.ok = report.missing.length === 0 && report.corrupt.length === 0;
    if (report.ok) {
      const verifiedAt = iso(deps.now());
      await deps.library.update(tourId, (current) =>
        current?.active ? { ...current, active: { ...current.active, verifiedAt } } : current,
      );
    }
    return report;
  });
}
