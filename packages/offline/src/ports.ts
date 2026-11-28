/**
 * Storage interfaces. Clients supply the adapters: Cache Storage and IndexedDB
 * in apps/web, the file system in a native client, plain maps in tests.
 */
import type { PackAsset, PackManifest } from './manifest.ts';

/** Thrown by an adapter when the device refuses a write for lack of space. */
export class StorageFullError extends Error {
  constructor(message = 'Device storage is exhausted', options?: ErrorOptions) {
    super(message, options);
    this.name = 'StorageFullError';
  }
}

/** Content-addressed asset bytes, keyed by SHA-256. */
export interface AssetStore {
  has(sha256: string): Promise<boolean>;
  put(sha256: string, data: Uint8Array, mediaType: string): Promise<void>;
  get(sha256: string): Promise<Uint8Array | undefined>;
  delete(sha256: string): Promise<void>;
  keys(): Promise<string[]>;
}

export type PackOrigin = 'prepared' | 'saved';

export type TransferReason =
  /** The manifest or an asset could not be fetched: no reception or provider outage. */
  | 'network'
  /** The device has too little space, found before or during the download. */
  | 'quota'
  /** Downloaded bytes do not match the manifest size or hash. */
  | 'integrity'
  /** The manifest is malformed or uses a schema this build does not read. */
  | 'invalid-manifest'
  /** A source in the pack does not permit offline use, or its rights are not confirmed. */
  | 'rights'
  /** The user cancelled. */
  | 'aborted'
  /** The app was closed or suspended while downloading. */
  | 'interrupted'
  /** The device rejected a write for another reason. */
  | 'storage';

export interface InstalledPack {
  manifest: PackManifest;
  /** Optional assets that could not be stored when the pack was activated. */
  skipped: string[];
  installedAt: string;
  /** Last time every asset was re-hashed successfully. */
  verifiedAt: string;
}

export interface Transfer {
  /** Identifies the app session that runs the download. */
  sessionId: string;
  state: 'downloading' | 'failed';
  reason?: TransferReason;
  /** Technical detail for diagnostics. Not shown as the primary message. */
  detail?: string;
  /** German explanation from the contract, e.g. why a pack version cannot be read. */
  explanation?: string;
  failedAssetPath?: string;
  /** Present once the manifest has been fetched and validated. */
  manifest?: PackManifest;
  startedAt: string;
  updatedAt: string;
  bytesDone: number;
  bytesTotal?: number;
  /** Space reported free by the device when the download was planned. */
  availableBytes?: number;
}

export interface LibraryEntry {
  tourId: string;
  /** Shown in the library. The manifest carries no title; the tour document inside the pack does. */
  title: string;
  origin: PackOrigin;
  /** The complete pack that opens. Replaced only by another complete pack. */
  active?: InstalledPack;
  /** An update in progress or an incomplete one. Never served to the viewer. */
  transfer?: Transfer;
}

export interface LibraryStore {
  get(tourId: string): Promise<LibraryEntry | undefined>;
  list(): Promise<LibraryEntry[]>;
  /**
   * Atomic read-modify-write of one entry. `mutate` runs synchronously inside
   * the storage transaction; returning undefined removes the entry.
   */
  update(
    tourId: string,
    mutate: (current: LibraryEntry | undefined) => LibraryEntry | undefined,
  ): Promise<LibraryEntry | undefined>;
}

export interface QuotaProbe {
  /** Undefined when the platform does not report storage figures. */
  estimate(): Promise<{ quotaBytes: number; usageBytes: number } | undefined>;
}

export interface OfflineDeps {
  assets: AssetStore;
  library: LibraryStore;
  quota: QuotaProbe;
  /** Runs `task` while no other pack mutation runs, across tabs where the platform allows. */
  lock<T>(task: () => Promise<T>): Promise<T>;
  now(): Date;
  sessionId: string;
}

export type FetchAsset = (asset: PackAsset, manifest: PackManifest, signal?: AbortSignal) => Promise<Uint8Array>;
