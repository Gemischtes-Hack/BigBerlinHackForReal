import type { ThemeName } from '@wander/theme';
import type { LngLat } from '../../tour/model.ts';
import { bounds } from '../../tour/geometry.ts';
import { loadSlopeTile, slopePalette, slopeTile, SLOPE_PROTOCOL } from './terrainStyle.ts';

const TILE_SIZE = 256;
const MIN_ZOOM = 11;
const MAX_ZOOM = 15;

/** Starts requests only for tiles the flat Google view is displaying. */
export function googleSlopeOverlay(maps: typeof google.maps, map: google.maps.Map, theme: ThemeName) {
  const requests = new Map<Element, { controller: AbortController; url?: string }>();
  const overlay: google.maps.MapType = {
    alt: null, name: null, projection: null, radius: 6_378_137,
    tileSize: new maps.Size(TILE_SIZE, TILE_SIZE),
    minZoom: MIN_ZOOM,
    maxZoom: 22,
    getTile({ x, y }, zoom, document) {
      const image = document.createElement('img');
      image.alt = '';
      image.className = 'google-slope-tile';
      if (zoom < MIN_ZOOM || y < 0 || y >= 2 ** zoom) return null;
      const clip = document.createElement('div');
      Object.assign(clip.style, { width: '256px', height: '256px', overflow: 'hidden', position: 'relative' });
      clip.append(image);
      const z = Math.min(zoom, MAX_ZOOM);
      const scale = 2 ** (zoom - z);
      const wrappedX = ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom;
      const px = Math.floor(wrappedX / scale);
      const py = Math.floor(y / scale);
      Object.assign(image.style, {
        position: 'absolute', width: `${TILE_SIZE * scale}px`, height: `${TILE_SIZE * scale}px`,
        left: `${-(wrappedX % scale) * TILE_SIZE}px`, top: `${-(y % scale) * TILE_SIZE}px`,
        imageRendering: 'pixelated', opacity: '0.85',
      });
      const request: { controller: AbortController; url?: string } = { controller: new AbortController() };
      requests.set(clip, request);
      void loadSlopeTile(`${SLOPE_PROTOCOL}://${z}/${px}/${py}?theme=${theme}`, request.controller.signal).then((bytes) => {
        if (request.controller.signal.aborted) return;
        request.url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        image.src = request.url;
      }).catch(() => undefined);
      return clip;
    },
    releaseTile(tile) {
      if (!tile) return;
      const request = requests.get(tile);
      if (!request) return;
      request.controller.abort();
      if (request.url) URL.revokeObjectURL(request.url);
      requests.delete(tile);
    },
  };
  map.overlayMapTypes.push(overlay);
  return () => {
    const index = map.overlayMapTypes.getArray().indexOf(overlay);
    if (index >= 0) map.overlayMapTypes.removeAt(index);
    for (const tile of requests.keys()) overlay.releaseTile(tile);
  };
}

const latLimit = 85.05112878;
function tileY(lat: number, n: number) {
  const radians = Math.max(-latLimit, Math.min(latLimit, lat)) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) * n / 2;
}

interface SlopePatch {
  path: google.maps.LatLngLiteral[];
  fill: string;
}

/** A bounded, coarser slope grid for Google's terrain-draped 3D polygons. */
export async function stageSlopePatches(line: readonly LngLat[], theme: ThemeName, signal: AbortSignal): Promise<SlopePatch[]> {
  const [west, south, east, north] = bounds(line);
  const padding = 0.008;
  const extent = (z: number) => {
    const n = 2 ** z;
    const x = (lon: number) => Math.min(n - 1, Math.max(0, Math.floor((lon + 180) * n / 360)));
    return { left: x(west - padding), right: x(east + padding), top: Math.max(0, Math.floor(tileY(north + padding, n))),
      bottom: Math.min(n - 1, Math.floor(tileY(south - padding, n))) };
  };
  let zoom = 14;
  let tiles = extent(zoom);
  const count = () => (tiles.right - tiles.left + 1) * (tiles.bottom - tiles.top + 1);
  while (count() > 9 && zoom > MIN_ZOOM) tiles = extent(--zoom);
  if (count() > 9) throw new Error('Slope region exceeds the 3D tile budget');
  const n = 2 ** zoom;
  const palette = slopePalette(theme);
  const cssColour = ([r, g, b, a]: readonly number[]) => `rgba(${r}, ${g}, ${b}, ${(a ?? 0) / 255})`;
  const fills = ['', cssColour(palette.steep), cssColour(palette.verySteep)];
  const lonAt = (x: number) => x / n * 360 - 180;
  const latAt = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const cell = 16;
  const jobs = [];
  for (let y = tiles.top; y <= tiles.bottom; y++) for (let x = tiles.left; x <= tiles.right; x++) {
    jobs.push(slopeTile(zoom, x, y, theme, signal).then(({ canvas, pixels }) => {
      const patches: SlopePatch[] = [];
      for (let row = 0; row < canvas.height; row += cell) {
        let first = 0;
        let previous = 0;
        for (let col = 0; col <= canvas.width; col += cell) {
          const middle = ((row + cell / 2) * canvas.width + col + cell / 2) * 4;
          const value = col >= canvas.width || !pixels[middle + 3] ? 0
            : pixels[middle] === palette.verySteep[0] && pixels[middle + 1] === palette.verySteep[1] ? 2 : 1;
          if (value === previous) continue;
          if (previous) {
            const w = lonAt(x + first / canvas.width), e = lonAt(x + col / canvas.width);
            const northEdge = latAt(y + row / canvas.height), southEdge = latAt(y + (row + cell) / canvas.height);
            patches.push({ fill: fills[previous]!, path: [{ lat: northEdge, lng: w }, { lat: northEdge, lng: e }, { lat: southEdge, lng: e }, { lat: southEdge, lng: w }] });
          }
          first = col;
          previous = value;
        }
      }
      return patches;
    }));
  }
  return (await Promise.all(jobs)).flat();
}
