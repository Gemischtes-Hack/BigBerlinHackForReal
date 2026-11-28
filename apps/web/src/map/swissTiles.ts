import * as maplibregl from 'maplibre-gl';
import { SWISS_PROTOCOL } from './style.ts';

/**
 * Outside its coverage swisstopo answers with a small blank white JPEG
 * (668 bytes at the time of writing). Real map tiles are far larger, and
 * a uniform lake tile that happens to be this small loses nothing, because
 * the topographic map underneath shows the same lake.
 */
const BLANK_TILE_MAX_BYTES = 1000;

let registered = false;

/** Lets the swisstopo layer fall back to the map beneath it outside Switzerland. */
export function registerSwissTiles(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(SWISS_PROTOCOL, async (params, abort) => {
    const url = params.url.replace(`${SWISS_PROTOCOL}://`, 'https://');
    const response = await fetch(url, { signal: abort.signal });
    if (!response.ok) throw new Error(`swisstopo tile ${response.status}`);
    const data = await response.arrayBuffer();
    // An empty body is drawn as a transparent tile.
    return { data: data.byteLength <= BLANK_TILE_MAX_BYTES ? new ArrayBuffer(0) : data };
  });
}
