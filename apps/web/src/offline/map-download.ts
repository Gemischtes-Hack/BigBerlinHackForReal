import type { SourcePermission, Tour } from '@wander/contracts';
import type { CorridorTile, PackFile } from '@wander/offline';
import { MAP_SCHEMA, PACK_PATHS, type MapDescriptor } from './pack-documents.ts';

export interface DownloadMap {
  tiles: CorridorTile[];
  bounds: MapDescriptor['bounds'];
  minzoom: number;
  maxzoom: number;
  maxBytes: number;
  permission: SourcePermission;
}

export async function prepareDownloadMap(tour: Tour): Promise<DownloadMap> {
  const response = await fetch('/api/maps/offline-plan', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tour }), signal: AbortSignal.timeout(12_000),
  });
  const body = await response.json() as DownloadMap & { error?: string };
  if (!response.ok) throw new Error(body.error ?? 'Die Karte kann derzeit nicht heruntergeladen werden.');
  return body;
}

export async function downloadMapFiles(map: DownloadMap, signal: AbortSignal): Promise<PackFile[]> {
  const descriptor: MapDescriptor = {
    schema: MAP_SCHEMA, bounds: map.bounds,
    basemap: { tiles: 'tiles/map/{z}/{x}/{y}.png', tileSize: 256, minzoom: map.minzoom, maxzoom: map.maxzoom },
    synthetic: false, notice: null,
  };
  const permissions = [map.permission];
  const files: PackFile[] = [{
    path: PACK_PATHS.map, data: new TextEncoder().encode(JSON.stringify(descriptor)), kind: 'basemap', mediaType: 'application/json', permissions,
  }];
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(5, map.tiles.length) }, async () => {
    for (;;) {
      signal.throwIfAborted();
      const tile = map.tiles[index++];
      if (!tile) break;
      const { z, x, y } = tile;
      const response = await fetch(`/api/maps/base/${z}/${x}/${y}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png') {
        throw new Error('Eine benötigte Kartenkachel war nicht verfügbar. Ein bestehender Download bleibt erhalten.');
      }
      files.push({ path: `tiles/map/${z}/${x}/${y}.png`, data: new Uint8Array(await response.arrayBuffer()), kind: 'basemap', mediaType: 'image/png', permissions });
    }
  }));
  return files;
}
