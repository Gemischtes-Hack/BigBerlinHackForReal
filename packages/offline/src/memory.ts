/** In-memory adapters for tests and for clients without durable storage. */
import { StorageFullError } from './ports.ts';
import type { AssetStore, LibraryEntry, LibraryStore, OfflineDeps, QuotaProbe } from './ports.ts';

export class MemoryAssetStore implements AssetStore {
  readonly blobs = new Map<string, Uint8Array>();
  /** Total bytes the store accepts. Undefined means unlimited. */
  capacityBytes: number | undefined;
  putCount = 0;

  constructor(capacityBytes?: number) {
    this.capacityBytes = capacityBytes;
  }

  get usageBytes(): number {
    let total = 0;
    for (const blob of this.blobs.values()) total += blob.byteLength;
    return total;
  }

  async has(sha256: string): Promise<boolean> {
    return this.blobs.has(sha256);
  }

  async put(sha256: string, data: Uint8Array): Promise<void> {
    if (this.capacityBytes !== undefined && this.usageBytes + data.byteLength > this.capacityBytes) {
      throw new StorageFullError();
    }
    this.putCount += 1;
    this.blobs.set(sha256, data.slice());
  }

  async get(sha256: string): Promise<Uint8Array | undefined> {
    return this.blobs.get(sha256)?.slice();
  }

  async delete(sha256: string): Promise<void> {
    this.blobs.delete(sha256);
  }

  async keys(): Promise<string[]> {
    return [...this.blobs.keys()];
  }
}

export class MemoryLibraryStore implements LibraryStore {
  private readonly entries = new Map<string, LibraryEntry>();

  async get(tourId: string): Promise<LibraryEntry | undefined> {
    const entry = this.entries.get(tourId);
    return entry ? structuredClone(entry) : undefined;
  }

  async list(): Promise<LibraryEntry[]> {
    return [...this.entries.values()].map((entry) => structuredClone(entry));
  }

  async update(
    tourId: string,
    mutate: (current: LibraryEntry | undefined) => LibraryEntry | undefined,
  ): Promise<LibraryEntry | undefined> {
    const current = this.entries.get(tourId);
    const next = mutate(current ? structuredClone(current) : undefined);
    if (next) this.entries.set(tourId, structuredClone(next));
    else this.entries.delete(tourId);
    return next ? structuredClone(next) : undefined;
  }
}

export function createSerialLock(): OfflineDeps['lock'] {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}

export interface MemoryDevice {
  assets: MemoryAssetStore;
  library: MemoryLibraryStore;
  lock: OfflineDeps['lock'];
  /** Set to make the device report storage figures; undefined mimics a platform without them. */
  reportedQuotaBytes: number | undefined;
  clock: { now: Date };
}

export function createMemoryDevice(options: { capacityBytes?: number; reportedQuotaBytes?: number; now?: Date } = {}): MemoryDevice {
  return {
    assets: new MemoryAssetStore(options.capacityBytes),
    library: new MemoryLibraryStore(),
    lock: createSerialLock(),
    reportedQuotaBytes: options.reportedQuotaBytes,
    clock: { now: options.now ?? new Date('2026-07-18T04:00:00Z') },
  };
}

/** Deps for one app session on a device. Call again with a new id to model a relaunch. */
export function openSession(device: MemoryDevice, sessionId: string): OfflineDeps {
  const quota: QuotaProbe = {
    async estimate() {
      if (device.reportedQuotaBytes === undefined) return undefined;
      return { quotaBytes: device.reportedQuotaBytes, usageBytes: device.assets.usageBytes };
    },
  };
  return {
    assets: device.assets,
    library: device.library,
    quota,
    lock: device.lock,
    now: () => new Date(device.clock.now),
    sessionId,
  };
}
