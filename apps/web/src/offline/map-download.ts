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
  format?: 'vector' | 'raster';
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
  const vector = map.format === 'vector';
  const suffix = vector ? 'pbf' : 'png';
  const contentType = vector ? 'application/vnd.mapbox-vector-tile' : 'image/png';
  const descriptor: MapDescriptor = {
    schema: MAP_SCHEMA, bounds: map.bounds,
    basemap: { tiles: `tiles/map/{z}/{x}/{y}.${suffix}`, format: vector ? 'vector' : 'raster', tileSize: 256, minzoom: map.minzoom, maxzoom: map.maxzoom },
    synthetic: false, notice: null,
  };
  const permissions = [map.permission];
  const files: PackFile[] = [{
    path: PACK_PATHS.map, data: new TextEncoder().encode(JSON.stringify(descriptor)), kind: 'basemap', mediaType: 'application/json', permissions,
  }];
  let index = 0;
  let bytes = 0;
  await Promise.all(Array.from({ length: Math.min(4, map.tiles.length) }, async () => {
    for (;;) {
      signal.throwIfAborted();
      const tile = map.tiles[index++];
      if (!tile) break;
      const { z, x, y } = tile;
      const url = `/api/maps/base/${z}/${x}/${y}`;
      const fetchTile = () => fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(17_000)]) });
      let response = await fetchTile();
      if (response.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        signal.throwIfAborted();
        response = await fetchTile();
      }
      const empty = vector && response.status === 204;
      if (!response.ok || (!empty && response.headers.get('content-type')?.split(';')[0] !== contentType)) {
        throw new Error('Eine benötigte Kartenkachel war nicht verfügbar. Ein bestehender Download bleibt erhalten.');
      }
      // A vector tile with no layers is encoded as an empty layer with a version, so MapLibre can parse it.
      const data = empty ? Uint8Array.from([26, 9, 120, 2, 10, 5, 101, 109, 112, 116, 121]) : new Uint8Array(await response.arrayBuffer());
      bytes += data.length;
      if (bytes > map.maxBytes) throw new Error('Das Kartengebiet überschreitet die Downloadgröße.');
      files.push({ path: `tiles/map/${z}/${x}/${y}.${suffix}`, data, kind: 'basemap', mediaType: contentType, permissions });
    }
  }));
  return files;
}
