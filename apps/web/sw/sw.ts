/// <reference lib="webworker" />
/**
 * Service worker: makes the app shell and saved packs available with no server.
 *
 *   navigation, shell files        cache-first from the precache built with this worker
 *   /offline/packs/<tourId>/<path> resolved against the tour's ACTIVE manifest, bytes from the asset cache
 *   /voice/, /models/voice/        offline voice runtimes and weights, cache-first from the voice cache
 *   everything else                network, untouched (pack downloads, API calls)
 *
 * The worker never downloads pack data itself. The page stages downloads and
 * switches the active manifest in IndexedDB; this worker only reads it, so a
 * half-finished update can never be served.
 */
import type { PackAsset, PackManifest } from '@wander/contracts';

import { isVoicePath, VOICE_CACHE } from '../src/voice/offline/files.ts';
import { ASSET_CACHE, ASSET_PREFIX, CHANNEL_NAME, idbLibrary } from '../src/offline/web-adapters.ts';

declare const self: ServiceWorkerGlobalScope;
/** Injected by vite.sw.config.ts after the app build. */
declare const __SHELL__: { buildId: string; files: string[] };

const SHELL_CACHE_PREFIX = 'wander-shell-';
const SHELL_CACHE = `${SHELL_CACHE_PREFIX}${__SHELL__.buildId}`;
const SHELL_PATHS = new Set(__SHELL__.files);
/** Tour ids follow IdSchema of the contract. */
const PACK_ROUTE = /^\/offline\/packs\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/(.+)$/;

function findAsset(manifest: PackManifest, path: string): PackAsset | undefined {
  return manifest.assets.find((asset) => asset.path === path);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // All or nothing: a shell that is only partly cached must not take over.
      await Promise.all(
        __SHELL__.files.map(async (path) => {
          const response = await fetch(path, { cache: 'reload' });
          if (!response.ok) throw new Error(`Precache failed for ${path}: HTTP ${response.status}`);
          await cache.put(path, response);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

/** Active manifests by tour, kept while the worker lives and dropped when the page reports a change. */
const manifests = new Map<string, PackManifest | null>();

const channel = new BroadcastChannel(CHANNEL_NAME);
channel.onmessage = () => manifests.clear();
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'library-changed') manifests.clear();
});

async function activeManifest(tourId: string, reload: boolean): Promise<PackManifest | null> {
  if (!reload && manifests.has(tourId)) return manifests.get(tourId)!;
  const manifest = (await idbLibrary.get(tourId))?.active?.manifest ?? null;
  manifests.set(tourId, manifest);
  return manifest;
}

function notFound(reason: string): Response {
  return new Response(JSON.stringify({ error: reason }), {
    status: 404,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-wander-source': 'offline-pack' },
  });
}

async function servePackAsset(tourId: string, path: string): Promise<Response> {
  const cache = await caches.open(ASSET_CACHE);
  for (const reload of [false, true]) {
    const manifest = await activeManifest(tourId, reload);
    const asset = manifest ? findAsset(manifest, path) : undefined;
    const stored = asset ? await cache.match(`${ASSET_PREFIX}${asset.sha256}`) : undefined;
    // The stored response already carries the asset's media type and length.
    if (manifest && asset && stored) return stored;
    // A miss may mean the cached manifest predates an update or a deletion: read again once.
  }
  const manifest = manifests.get(tourId);
  if (!manifest) return notFound('tour-not-saved');
  return notFound(findAsset(manifest, path) ? 'asset-missing-on-device' : 'not-in-pack');
}

async function serveShell(path: string, request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(path);
  if (!cached) return fetch(request);
  // Safari refuses a response for a navigation if it was ever redirected; hand out a clean copy.
  return cached.redirected ? new Response(await cached.blob(), { status: 200, headers: cached.headers }) : cached;
}

/** The page stores the voice files while online; a file fetched here on the way is kept too. */
async function serveVoice(request: Request, path: string): Promise<Response> {
  const cache = await caches.open(VOICE_CACHE);
  const cached = await cache.match(path);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.status === 200) await cache.put(path, response.clone());
    return response;
  } catch {
    return new Response('offline and not stored', { status: 504, headers: { 'cache-control': 'no-store' } });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pack = PACK_ROUTE.exec(url.pathname);
  if (pack) {
    event.respondWith(servePackAsset(pack[1]!, pack[2]!));
    return;
  }
  if (isVoicePath(url.pathname)) {
    event.respondWith(serveVoice(request, url.pathname));
    return;
  }
  // Hosted endpoints keep their own responses, so sign-in and pack downloads are never shadowed by the shell.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/packs/')) return;
  if (request.mode === 'navigate') {
    // Honor server access checks when online. Only a transport failure opens the cached app.
    // The model page is its own entry; every other route, the Home Screen start included, is the app.
    const page = /^\/(model|benchmark)(\.html)?\/?$/.test(url.pathname) ? '/model.html' : '/index.html';
    event.respondWith(fetch(request).catch(() => serveShell(page, request)));
    return;
  }
  if (SHELL_PATHS.has(url.pathname)) {
    event.respondWith(serveShell(url.pathname, request));
  }
});
