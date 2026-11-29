import type { Tour } from '@wander/contracts';

export interface CorridorTile { z: number; x: number; y: number }

const MAX_TILES = 180;
const MIN_ZOOM = 6;
const MAX_ZOOM = 14;
const CLAMP_LAT = 85.05112878;

export function mapCorridor(tour: Tour): {
  tiles: CorridorTile[];
  bounds: [number, number, number, number];
  minzoom: number;
  maxzoom: number;
} | null {
  const points = tour.stages.flatMap((stage) => stage.geometry.coordinates);
  let west = 180, south = 90, east = -180, north = -90;
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  if (points.length < 2 || east - west > 180 || north > CLAMP_LAT || south < -CLAMP_LAT) return null;
  const paddingLat = 0.02;
  const paddingLon = Math.min(0.18, paddingLat / Math.cos((south + north) / 2 * Math.PI / 180));
  const bounds: [number, number, number, number] = [
    Math.max(-180, west - paddingLon), Math.max(-CLAMP_LAT, south - paddingLat),
    Math.min(180, east + paddingLon), Math.min(CLAMP_LAT, north + paddingLat),
  ];
  const tiles: CorridorTile[] = [];
  const tile = (lon: number, lat: number, z: number) => {
    const scale = 2 ** z;
    const x = Math.max(0, Math.min(scale - 1, Math.floor((lon + 180) / 360 * scale)));
    const yFloat = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale;
    const y = Math.max(0, Math.min(scale - 1, Math.floor(yFloat)));
    return { x, y };
  };
  for (let z = MIN_ZOOM; z <= MAX_ZOOM; z++) {
    // Cover the whole padded bounding box if the resulting download fits. Every zoom we advertise is complete.
    const nw = tile(bounds[0], bounds[3], z), se = tile(bounds[2], bounds[1], z);
    const count = (se.x - nw.x + 1) * (se.y - nw.y + 1);
    if (tiles.length + count > MAX_TILES) break;
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) tiles.push({ z, x, y });
    }
  }
  const last = tiles.at(-1);
  return last && last.z >= 10 ? { tiles, bounds, minzoom: MIN_ZOOM, maxzoom: last.z } : null;
}
