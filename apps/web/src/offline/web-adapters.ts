/**
 * Browser storage adapters for @wander/offline. Used by the page and by the
 * service worker, so this file only touches APIs both contexts have.
 *
 *   IndexedDB `wander-offline` / `library`  one record per tour: active manifest and transfer state
 *   Cache Storage `wander-pack-assets-v1`   asset bytes, keyed by SHA-256
 */
// Imported from the ports entry, which has no dependencies, to keep the service worker small.
import { StorageFullError } from '@wander/offline/ports';
import type { AssetStore, LibraryEntry, LibraryStore, OfflineDeps, QuotaProbe } from '@wander/offline/ports';

export const DB_NAME = 'wander-offline';
export const LIBRARY_STORE = 'library';
export const ASSET_CACHE = 'wander-pack-assets-v1';
export const ASSET_PREFIX = '/__cas/';
export const LOCK_NAME = 'wander-offline-packs';
export const CHANNEL_NAME = 'wander-offline';

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'QuotaExceededError' || /quota/i.test(error.message);
}

function mapStorageError(error: unknown): unknown {
  return isQuotaError(error) ? new StorageFullError(undefined, { cause: error }) : error;
}

let dbPromise: Promise<IDBDatabase> | undefined;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(LIBRARY_STORE, { keyPath: 'tourId' });
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another context upgrades or deletes the database: let go, reopen on next use.
      db.onversionchange = () => {
        db.close();
        dbPromise = undefined;
      };
      db.onclose = () => {
        dbPromise = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB is blocked by another open connection'));
  }).catch((error: unknown) => {
    dbPromise = undefined;
    throw error;
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const idbLibrary: LibraryStore = {
  async get(tourId) {
    const db = await openDb();
    return requestToPromise<LibraryEntry | undefined>(db.transaction(LIBRARY_STORE).objectStore(LIBRARY_STORE).get(tourId));
  },

  async list() {
    const db = await openDb();
    return requestToPromise<LibraryEntry[]>(db.transaction(LIBRARY_STORE).objectStore(LIBRARY_STORE).getAll());
  },

  async update(tourId, mutate) {
    const db = await openDb();
    return new Promise<LibraryEntry | undefined>((resolve, reject) => {
      // Strict durability: the switch to a new pack must survive the app being killed right after.
      const tx = db.transaction(LIBRARY_STORE, 'readwrite', { durability: 'strict' });
      const store = tx.objectStore(LIBRARY_STORE);
      let next: LibraryEntry | undefined;
      let failure: unknown;
      const read = store.get(tourId);
      read.onsuccess = () => {
        try {
          next = mutate(read.result as LibraryEntry | undefined);
          if (next) store.put(next);
          else store.delete(tourId);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(mapStorageError(failure ?? tx.error ?? new Error('IndexedDB transaction aborted')));
    });
  },
};

function assetUrl(sha256: string): string {
  return `${ASSET_PREFIX}${sha256}`;
}

export const cacheAssets: AssetStore = {
  async has(sha256) {
    const cache = await caches.open(ASSET_CACHE);
    return (await cache.match(assetUrl(sha256))) !== undefined;
  },

  async put(sha256, data, mediaType) {
    try {
      const cache = await caches.open(ASSET_CACHE);
      await cache.put(
        assetUrl(sha256),
        new Response(new Blob([data as Uint8Array<ArrayBuffer>], { type: mediaType }), {
          headers: { 'content-type': mediaType, 'content-length': String(data.byteLength) },
        }),
      );
    } catch (error) {
      throw mapStorageError(error);
    }
  },

  async get(sha256) {
    const cache = await caches.open(ASSET_CACHE);
    const response = await cache.match(assetUrl(sha256));
    return response ? new Uint8Array(await response.arrayBuffer()) : undefined;
  },

  async delete(sha256) {
    const cache = await caches.open(ASSET_CACHE);
    await cache.delete(assetUrl(sha256));
  },

  async keys() {
    const cache = await caches.open(ASSET_CACHE);
    return (await cache.keys()).map((request) => new URL(request.url).pathname.slice(ASSET_PREFIX.length));
  },
};

export const storageQuota: QuotaProbe = {
  async estimate() {
    // Safari before 17 has no estimate(); the installer then relies on the failed write.
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    if (typeof estimate?.quota !== 'number' || typeof estimate.usage !== 'number') return undefined;
    return { quotaBytes: estimate.quota, usageBytes: estimate.usage };
  },
};

let localTail: Promise<unknown> = Promise.resolve();

/** One pack mutation at a time, across tabs where Web Locks exist. */
export function packLock<T>(task: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(LOCK_NAME, task) as Promise<T>;
  const run = localTail.then(task, task);
  localTail = run.catch(() => undefined);
  return run;
}

export function createWebDeps(sessionId: string): OfflineDeps {
  return { assets: cacheAssets, library: idbLibrary, quota: storageQuota, lock: packLock, now: () => new Date(), sessionId };
}
