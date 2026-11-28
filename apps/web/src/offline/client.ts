/**
 * Page-side entry to offline tours: wires @wander/offline to browser storage,
 * downloads packs from the host and tells the UI and the service worker when
 * the library changes.
 */
import { toGeoJson, type SourcePermission, type Tour as ContractTour } from '@wander/contracts';
import {
  createPack,
  deleteAllPacks,
  deletePack,
  discardTransfer,
  inspectPack,
  installPack,
  listLibrary,
  readAsset,
  recoverInterruptedTransfers,
  verifyPack,
} from '@wander/offline';
import type { InstallResult, LibraryEntry, PackHealth, PackOrigin, Transfer, VerifyReport } from '@wander/offline';

import { PACK_PATHS } from './pack-documents.ts';
import { CHANNEL_NAME, createWebDeps } from './web-adapters.ts';

export const CATALOG_URL = '/packs/catalog.json';
const ASSET_TIMEOUT_MS = 30_000;

const sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const deps = createWebDeps(sessionId);

export interface CatalogTour {
  tourId: string;
  title: string;
  packId: string;
  packVersion: number;
  createdAt: string;
  bytes: number;
  /** Relative to the catalog. */
  manifestUrl: string;
  distanceM?: number;
  ascentM?: number;
  synthetic?: boolean;
}

export interface Progress {
  bytesDone: number;
  bytesTotal: number;
}

// --- change notification ----------------------------------------------------

const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL_NAME);
if (channel) channel.onmessage = () => listeners.forEach((listener) => listener());

function announceChange(): void {
  listeners.forEach((listener) => listener());
  channel?.postMessage({ type: 'library-changed' });
  navigator.serviceWorker?.controller?.postMessage({ type: 'library-changed' });
}

/** Calls `listener` whenever the library or a running download changes, in this tab or another. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- launch -------------------------------------------------------------------

export type ShellState =
  /** The service worker controls this page: a relaunch works without a server. */
  | 'ready'
  /** Installed but this page was loaded before it took control. */
  | 'installing'
  /** Development build or a browser without service workers. */
  | 'unavailable'
  | 'failed';

let shellState: ShellState = 'unavailable';
let shellError: string | undefined;

export function getShellState(): { state: ShellState; error?: string } {
  return shellError === undefined ? { state: shellState } : { state: shellState, error: shellError };
}

/** Run once on launch: registers the service worker and names downloads the last session left unfinished. */
export async function startOffline(): Promise<void> {
  // Reachable from the console and from acceptance tests; holds no secrets.
  (window as unknown as { wanderOffline: unknown }).wanderOffline = { saveTour, loadLibrary, removeAllTours, readDeviceState };
  void recoverInterruptedTransfers(deps).then((recovered) => {
    if (recovered.length > 0) announceChange();
  });

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  shellState = navigator.serviceWorker.controller ? 'ready' : 'installing';
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    shellState = 'ready';
    listeners.forEach((listener) => listener());
  });
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) shellState = 'ready';
  } catch (error) {
    shellState = 'failed';
    shellError = error instanceof Error ? error.message : String(error);
  }
  listeners.forEach((listener) => listener());
}

// --- catalog ------------------------------------------------------------------

export async function loadCatalog(): Promise<CatalogTour[]> {
  const response = await fetch(CATALOG_URL, { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const document = (await response.json()) as { tours?: CatalogTour[] };
  if (!Array.isArray(document.tours)) throw new Error('catalog has no tours');
  return document.tours;
}

// --- downloads ----------------------------------------------------------------

const running = new Map<string, { progress: Progress | undefined; controller: AbortController }>();
/**
 * Failures of this session by tour. A device that is completely full can refuse
 * to store the record of a failed transfer; the user is still told.
 */
const unrecordedFailures = new Map<string, { title: string; origin: PackOrigin; transfer: Transfer }>();

export function getProgress(tourId: string): Progress | undefined {
  return running.get(tourId)?.progress;
}

export function isRunning(tourId: string): boolean {
  return running.has(tourId);
}

export function cancelDownload(tourId: string): void {
  running.get(tourId)?.controller.abort();
}

async function fetchBytes(url: string, signal: AbortSignal | undefined): Promise<Uint8Array> {
  // A lost connection can leave a request hanging; bound each one so the transfer is named instead of stuck.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new DOMException('No response within 30 s', 'TimeoutError')), ASSET_TIMEOUT_MS);
  const onAbort = () => timeout.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: timeout.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${new URL(url, location.href).pathname}`);
    return new Uint8Array(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

let persistence: boolean | undefined;

/** Asks the browser not to evict saved tours. Browsers may decline without telling why. */
async function requestPersistence(): Promise<void> {
  try {
    persistence = (await navigator.storage?.persist?.()) ?? undefined;
  } catch {
    persistence = undefined;
  }
}

export interface SaveRequest {
  tourId: string;
  /** Shown in the library. */
  title: string;
  /** Absolute or root-relative URL of the pack manifest; assets resolve beside it. */
  manifestUrl: string;
  origin: PackOrigin;
}

/** „Für unterwegs speichern“ and „Aktualisieren“: stages the pack, then switches to it. */
export async function saveTour(request: SaveRequest): Promise<InstallResult> {
  const controller = new AbortController();
  const state: { progress: Progress | undefined; controller: AbortController } = { progress: undefined, controller };
  running.set(request.tourId, state);
  announceChange();
  const manifestUrl = new URL(request.manifestUrl, location.href).href;
  try {
    await requestPersistence();
    const result = await installPack(deps, {
      tourId: request.tourId,
      title: request.title,
      origin: request.origin,
      signal: controller.signal,
      loadManifest: async (signal) => JSON.parse(new TextDecoder().decode(await fetchBytes(manifestUrl, signal))) as unknown,
      fetchAsset: (asset, _manifest, signal) => fetchBytes(new URL(asset.path, manifestUrl).href, signal),
      onProgress: (progress) => {
        state.progress = progress;
        listeners.forEach((listener) => listener());
      },
    });
    if (result.status === 'failed' && result.entry.transfer) {
      unrecordedFailures.set(request.tourId, { title: request.title, origin: request.origin, transfer: result.entry.transfer });
    } else {
      unrecordedFailures.delete(request.tourId);
    }
    return result;
  } finally {
    running.delete(request.tourId);
    announceChange();
  }
}

/** Rights of a planned tour's documents: route from OSM via BRouter, weather from Open-Meteo. */
const PLANNED_SOURCES: SourcePermission[] = [
  {
    providerId: 'brouter-hiking-mountain',
    providerName: 'BRouter auf OpenStreetMap-Daten',
    attribution: '© OpenStreetMap-Mitwirkende',
    license: 'ODbL 1.0',
    offlineUse: 'permitted',
    termsUrl: 'https://www.openstreetmap.org/copyright',
  },
  {
    providerId: 'open-meteo',
    providerName: 'Open-Meteo',
    attribution: 'Wetterdaten von Open-Meteo.com',
    license: 'CC BY 4.0',
    offlineUse: 'permitted',
    termsUrl: 'https://open-meteo.com/en/license',
  },
];

const encodeJson = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);

/**
 * „Für unterwegs speichern“ for a tour built in this browser (from the planner):
 * the pack is assembled on the device and installed like a downloaded one.
 * It carries the tour and its route; no base map tiles yet.
 */
export async function saveBuiltTour(tour: ContractTour): Promise<InstallResult> {
  const previous = (await listLibrary(deps)).find((entry) => entry.tourId === tour.id)?.active?.manifest.packVersion ?? 0;
  const pack = await createPack({
    packId: `pack-${tour.id}`,
    tourId: tour.id,
    packVersion: previous + 1,
    createdAt: tour.generatedAt,
    files: [
      { path: PACK_PATHS.tour, data: encodeJson(tour), kind: 'tour', mediaType: 'application/json', permissions: PLANNED_SOURCES },
      { path: PACK_PATHS.route, data: encodeJson(toGeoJson(tour)), kind: 'route_overlay', mediaType: 'application/geo+json', permissions: PLANNED_SOURCES },
    ],
  });
  running.set(tour.id, { progress: undefined, controller: new AbortController() });
  announceChange();
  try {
    await requestPersistence();
    return await installPack(deps, {
      tourId: tour.id,
      title: tour.title,
      origin: 'saved',
      loadManifest: async () => JSON.parse(JSON.stringify(pack.manifest)) as unknown,
      fetchAsset: async (asset) => {
        const data = pack.files.get(asset.path);
        if (!data) throw new Error(`missing ${asset.path}`);
        return data;
      },
    });
  } finally {
    running.delete(tour.id);
    announceChange();
  }
}

// --- library ------------------------------------------------------------------

export interface LibraryRow {
  entry: LibraryEntry;
  health: PackHealth;
}

/** Adds a failure of this session that the device could not store. */
function withUnrecordedFailure(tourId: string, entry: LibraryEntry | undefined): LibraryEntry | undefined {
  const failure = unrecordedFailures.get(tourId);
  if (!failure || entry?.transfer || running.has(tourId)) return entry;
  return { ...(entry ?? { tourId, title: failure.title, origin: failure.origin }), transfer: failure.transfer };
}

export async function loadLibrary(): Promise<LibraryRow[]> {
  const rows: LibraryRow[] = [];
  const stored = await listLibrary(deps);
  const known = new Set(stored.map((entry) => entry.tourId));
  const unstored = [...unrecordedFailures.keys()].filter((tourId) => !known.has(tourId)).map((tourId) => withUnrecordedFailure(tourId, undefined)!);
  for (const entry of [...stored, ...unstored]) {
    rows.push({ entry: withUnrecordedFailure(entry.tourId, entry)!, health: (await inspectPack(deps, entry.tourId)).health });
  }
  return rows;
}

export async function openTour(tourId: string): Promise<LibraryRow | undefined> {
  const { entry, health } = await inspectPack(deps, tourId);
  const merged = withUnrecordedFailure(tourId, entry);
  return merged ? { entry: merged, health } : undefined;
}

export async function removeTour(tourId: string): Promise<void> {
  await deletePack(deps, tourId);
  announceChange();
}

export async function removeAllTours(): Promise<void> {
  await deleteAllPacks(deps);
  announceChange();
}

export async function dropTransfer(tourId: string): Promise<void> {
  unrecordedFailures.delete(tourId);
  await discardTransfer(deps, tourId);
  announceChange();
}

export async function checkTour(tourId: string): Promise<VerifyReport | undefined> {
  const report = await verifyPack(deps, tourId);
  announceChange();
  return report;
}

/** Reads a JSON document of the active pack straight from device storage. Undefined when the pack has no such file. */
export async function readPackJson(tourId: string, path: string): Promise<unknown> {
  const found = await readAsset(deps, tourId, path);
  return found ? (JSON.parse(new TextDecoder().decode(found.data)) as unknown) : undefined;
}

/** Catalog entry → request for saveTour. */
export function saveRequestFor(tour: CatalogTour, origin: PackOrigin): SaveRequest {
  return { tourId: tour.tourId, title: tour.title, manifestUrl: new URL(tour.manifestUrl, new URL(CATALOG_URL, location.href)).href, origin };
}

/** URL the service worker answers from the active pack, for map tiles and other fetched assets. */
export function packAssetUrl(tourId: string, path: string): string {
  return `${location.origin}/offline/packs/${tourId}/${path}`;
}

// --- device state ---------------------------------------------------------------

export interface DeviceState {
  online: boolean;
  standalone: boolean;
  shell: ShellState;
  shellError?: string;
  usageBytes?: number;
  quotaBytes?: number;
  /** undefined when the browser does not say. */
  persisted?: boolean;
  userAgent: string;
  buildId: string;
}

export async function readDeviceState(): Promise<DeviceState> {
  const estimate = await deps.quota.estimate();
  let persisted = persistence;
  try {
    persisted = (await navigator.storage?.persisted?.()) ?? persisted;
  } catch {
    // keep the last known answer
  }
  const shell = getShellState();
  return {
    online: navigator.onLine,
    standalone:
      window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    shell: shell.state,
    ...(shell.error === undefined ? {} : { shellError: shell.error }),
    ...(estimate ? { usageBytes: estimate.usageBytes, quotaBytes: estimate.quotaBytes } : {}),
    ...(persisted === undefined ? {} : { persisted }),
    userAgent: navigator.userAgent,
    buildId: __BUILD_ID__,
  };
}
