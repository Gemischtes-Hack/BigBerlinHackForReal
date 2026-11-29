/**
 * Page-side entry to offline tours: wires @wander/offline to browser storage,
 * downloads packs from the host and tells the UI and the service worker when
 * the library changes.
 */
import type { SeasonalOutlook } from '@wander/forecast';
import { loadAccount, localAccountId } from '../account.ts';
import { isAccountRoute } from '../planning/client.ts';
import { plannedTrip } from '../tour/planned.ts';
import { tripFromTour } from '../supplies/trip.ts';
import { loadTourSupplies } from '../supplies/client.ts';
import { accountBriefings, deviceBriefings, newestBriefings, type Briefings } from '../briefing/client.ts';
import { downloadMapFiles, type DownloadMap } from './map-download.ts';
import { toGeoJson, type SourcePermission, type Tour as ContractTour } from '@wander/contracts';
import {
  createPack,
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

const MET_PERMISSION: SourcePermission = {
  providerId: 'met-no', providerName: 'MET Norway',
  attribution: 'Wetterdaten vom Norwegischen Meteorologischen Institut',
  license: 'CC BY 4.0', offlineUse: 'permitted', termsUrl: 'https://api.met.no/doc/License',
};

const SLF_PERMISSION: SourcePermission = {
  providerId: 'slf', providerName: 'WSL-Institut für Schnee- und Lawinenforschung SLF',
  attribution: '© WSL-Institut für Schnee- und Lawinenforschung SLF',
  license: 'CC BY 4.0', offlineUse: 'permitted', termsUrl: 'https://www.slf.ch/',
};

const GOOGLE_WEATHER_PERMISSION: SourcePermission = {
  providerId: 'google-weather', providerName: 'Google Maps Platform · Weather API',
  attribution: 'Enthält Wetterdaten von Google Maps',
  license: 'Google Maps Platform Terms, Zwischenspeicherung höchstens 1 Stunde', offlineUse: 'permitted',
  termsUrl: 'https://cloud.google.com/terms/maps-platform/eea/maps-service-terms',
};

const SUPPLY_PERMISSION: SourcePermission = {
  providerId: 'wander-supplies', providerName: 'Wander', attribution: 'Wander · persönlicher Tourenplan',
  license: 'Private device copy', offlineUse: 'permitted', termsUrl: null,
};

const BRIEFING_PERMISSION: SourcePermission = {
  providerId: 'wander-briefing', providerName: 'Wander', attribution: 'Wander · Briefing aus den gespeicherten Tourdaten',
  license: 'Private device copy', offlineUse: 'permitted', termsUrl: null,
};

/** Newest briefing text per language from the account, this device and the previous download. */
async function packBriefings(tourId: string, account: boolean): Promise<Briefings> {
  const [remote, cached] = await Promise.all([
    account ? accountBriefings(tourId).catch(() => ({})) : {},
    readPackJson(tourId, PACK_PATHS.briefing).then((raw) => (raw as { briefings?: Briefings } | undefined)?.briefings).catch(() => undefined),
  ]);
  return newestBriefings(remote, deviceBriefings(tourId), cached);
}

const encodeJson = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);

/**
 * „Für unterwegs speichern“ for a tour built in this browser (from the planner):
 * the pack is assembled on the device and installed like a downloaded one.
 * Account routes carry the selected licensed map and exportable snapshots.
 */
export async function saveBuiltTour(tour: ContractTour, map?: DownloadMap, seasonal?: SeasonalOutlook): Promise<InstallResult> {
  if (running.has(tour.id)) throw new Error('Für diese Tour läuft bereits ein Download.');
  const account = isAccountRoute(tour.id) ? await loadAccount() : null;
  if (isAccountRoute(tour.id) && (!account || !map)) throw new Error('Bitte melde dich an und lade die Karte für diese Tour.');
  const state = { progress: undefined, controller: new AbortController() };
  if (running.has(tour.id)) throw new Error('Für diese Tour läuft bereits ein Download.');
  running.set(tour.id, state);
  announceChange();
  try {
    const previous = (await listLibrary(deps)).find((entry) => entry.tourId === tour.id)?.active?.manifest.packVersion ?? 0;
    await requestPersistence();
    const signal = state.controller.signal;
    const [mapFiles, supplies, briefings] = await Promise.all([
      map ? downloadMapFiles(map, signal) : [],
      account ? loadTourSupplies(tour.id).catch(async () => {
        const cached = await readPackJson(tour.id, PACK_PATHS.supplies).catch(() => undefined);
        return (cached as { results?: Awaited<ReturnType<typeof loadTourSupplies>> } | undefined)?.results ?? {};
      }) : {},
      packBriefings(tour.id, Boolean(account)),
    ]);
    const providers = new Set(tour.evidence.map((evidence) => evidence.provider.id));
    const sources = [...PLANNED_SOURCES, ...[SLF_PERMISSION, MET_PERMISSION, GOOGLE_WEATHER_PERMISSION].filter((permission) => providers.has(permission.providerId))];
    const pack = await createPack({
      packId: account ? `pack-${account.id}-${tour.id}` : `pack-${tour.id}`,
      tourId: tour.id,
      packVersion: previous + 1,
      createdAt: tour.generatedAt,
      files: [
        { path: PACK_PATHS.tour, data: encodeJson(tour), kind: 'tour', mediaType: 'application/json', permissions: sources },
        { path: PACK_PATHS.route, data: encodeJson(toGeoJson(tour)), kind: 'route_overlay', mediaType: 'application/geo+json', permissions: sources },
        ...mapFiles,
        ...(Object.keys(supplies).length ? [{ path: PACK_PATHS.supplies, data: encodeJson({ results: supplies, trip: tripFromTour(tour, plannedTrip(tour.id)) }), kind: 'other' as const, mediaType: 'application/json', permissions: [SUPPLY_PERMISSION] }] : []),
        ...(Object.keys(briefings).length ? [{ path: PACK_PATHS.briefing, data: encodeJson({ briefings }), kind: 'other' as const, mediaType: 'application/json', permissions: [BRIEFING_PERMISSION] }] : []),
        ...(seasonal ? [{ path: PACK_PATHS.seasonal, data: encodeJson(seasonal), kind: 'other' as const, mediaType: 'application/json', permissions: [PLANNED_SOURCES[1]!] }] : []),
      ],
    });
    return await installPack(deps, {
      tourId: tour.id,
      title: tour.title,
      origin: 'saved',
      signal,
      loadManifest: async () => JSON.parse(JSON.stringify(pack.manifest)) as unknown,
      fetchAsset: async (asset) => {
        const data = pack.files.get(asset.path);
        if (!data) throw new Error(`missing ${asset.path}`);
        return data;
      },
    });
  } finally {
    state.controller.abort();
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

function canOpen(entry: LibraryEntry, owner: string | undefined): boolean {
  if (!isAccountRoute(entry.tourId)) return true;
  return Boolean(owner && entry.active?.manifest.packId === `pack-${owner}-${entry.tourId}`);
}

export async function loadLibrary(): Promise<LibraryRow[]> {
  const rows: LibraryRow[] = [];
  const stored = await listLibrary(deps);
  const owner = stored.some((entry) => isAccountRoute(entry.tourId)) ? await localAccountId() : undefined;
  const known = new Set(stored.map((entry) => entry.tourId));
  const unstored = [...unrecordedFailures.keys()].filter((tourId) => !known.has(tourId)).map((tourId) => withUnrecordedFailure(tourId, undefined)!);
  for (const entry of [...stored, ...unstored].filter((candidate) => canOpen(candidate, owner))) {
    rows.push({ entry: withUnrecordedFailure(entry.tourId, entry)!, health: (await inspectPack(deps, entry.tourId)).health });
  }
  return rows;
}

export async function openTour(tourId: string): Promise<LibraryRow | undefined> {
  const { entry, health } = await inspectPack(deps, tourId);
  const merged = withUnrecordedFailure(tourId, entry);
  return merged && (!isAccountRoute(tourId) || canOpen(merged, await localAccountId())) ? { entry: merged, health } : undefined;
}

export async function removeTour(tourId: string): Promise<void> {
  if (isAccountRoute(tourId) && !await openTour(tourId)) return;
  await deletePack(deps, tourId);
  announceChange();
}

export async function removeAllTours(): Promise<void> {
  for (const { entry } of await loadLibrary()) await deletePack(deps, entry.tourId);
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
  if (isAccountRoute(tourId) && !await openTour(tourId)) return undefined;
  const found = await readAsset(deps, tourId, path);
  return found ? (JSON.parse(new TextDecoder().decode(found.data)) as unknown) : undefined;
}

/** Reads a tile without depending on a service worker controlling this page. */
export async function readPackTile(tourId: string, path: string): Promise<ArrayBuffer> {
  const entry = await deps.library.get(tourId);
  if (!entry || (isAccountRoute(tourId) && !canOpen(entry, await localAccountId()))) throw new Error('Offlinekarte nicht verfügbar.');
  const found = await readAsset(deps, tourId, path);
  if (!found) throw new Error('Kachel fehlt im Download.');
  return new Uint8Array(found.data).buffer;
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
