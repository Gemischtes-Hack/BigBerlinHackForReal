import type { Position } from '@wander/contracts';
import type { Glacier, HutFeature, RouteLine } from '@wander/regional';
import { lineBbox } from '@wander/regional';
import { ProviderError } from '../providers/open-meteo.ts';
import type { Fetch } from '../providers/open-meteo.ts';

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const HUT_RADIUS_M = 2000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const OVERPASS_MIRRORS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', OVERPASS_URL];

/** Route bbox padded by the hut radius; distance filtering happens in @wander/regional. */
export function overpassQuery(line: RouteLine): string {
  const [w, s, e, n] = lineBbox(line);
  const padLat = HUT_RADIUS_M / 111_320;
  const padLon = padLat / Math.cos(((s + n) / 2) * (Math.PI / 180));
  const box = [s - padLat, w - padLon, n + padLat, e + padLon].map((v) => v.toFixed(5)).join(',');
  return [
    '[out:json][timeout:40];',
    `(way["natural"="glacier"](${box});relation["natural"="glacier"](${box}););`,
    'out geom;',
    `nwr["tourism"~"^(alpine_hut|wilderness_hut)$"](${box});`,
    'out center tags;',
  ].join('');
}

/** Tries each mirror in turn; the first usable answer wins. */
export async function fetchOverpass(fetch: Fetch, line: RouteLine): Promise<unknown> {
  const query = encodeURIComponent(overpassQuery(line));
  let last: unknown = new ProviderError('Overpass nicht erreichbar');
  for (const base of OVERPASS_MIRRORS) {
    try {
      const response = await fetch(`${base}?data=${query}`, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new ProviderError(`Overpass HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

type Way = Position[];

export function wayGeometry(geometry: unknown): Way {
  if (!Array.isArray(geometry)) return [];
  return geometry.filter(isRecord).map((node) => [Number(node['lon']), Number(node['lat'])] as Position);
}

const same = (a: Position | undefined, b: Position | undefined): boolean =>
  a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];

/** Joins open outer member ways end to end into closed rings. Fragments that never close are dropped. */
export function stitch(ways: Way[]): Way[] {
  const rings: Way[] = [];
  const open = ways.filter((way) => way.length > 1);
  while (open.length > 0) {
    let ring = open.shift() as Way;
    let grown = true;
    while (!same(ring[0], ring[ring.length - 1]) && grown) {
      grown = false;
      for (let i = 0; i < open.length; i += 1) {
        const way = open[i] as Way;
        const end = ring[ring.length - 1];
        if (same(end, way[0])) ring = [...ring, ...way.slice(1)];
        else if (same(end, way[way.length - 1])) ring = [...ring, ...[...way].reverse().slice(1)];
        else continue;
        open.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (same(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

export function parseOverpass(body: unknown): { glaciers: Glacier[]; huts: HutFeature[] } {
  if (!isRecord(body) || !Array.isArray(body['elements'])) throw new ProviderError('Overpass: elements missing');
  const glaciers: Glacier[] = [];
  const huts: HutFeature[] = [];
  for (const element of body['elements'].filter(isRecord)) {
    const tags = (isRecord(element['tags']) ? element['tags'] : {}) as Record<string, string>;
    const osmId = `${String(element['type'])}/${String(element['id'])}`;
    if (tags['natural'] === 'glacier') {
      if (element['type'] === 'way') {
        const ring = wayGeometry(element['geometry']);
        if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) glaciers.push({ osmId, name: tags['name'] ?? null, polygons: [[ring]] });
      } else if (element['type'] === 'relation' && Array.isArray(element['members'])) {
        const members = element['members'].filter(isRecord);
        const outers = stitch(members.filter((m) => m['role'] === 'outer').map((m) => wayGeometry(m['geometry'])));
        const inners = stitch(members.filter((m) => m['role'] === 'inner').map((m) => wayGeometry(m['geometry'])));
        // Inner rings are applied to every outer; good enough for point-in-polygon on a glacier.
        if (outers.length > 0) glaciers.push({ osmId, name: tags['name'] ?? null, polygons: outers.map((outer) => [outer, ...inners]) });
      }
      continue;
    }
    const lon = Number(element['lon'] ?? (isRecord(element['center']) ? element['center']['lon'] : Number.NaN));
    const lat = Number(element['lat'] ?? (isRecord(element['center']) ? element['center']['lat'] : Number.NaN));
    if (tags['tourism'] !== undefined && Number.isFinite(lon) && Number.isFinite(lat)) huts.push({ osmId, position: [lon, lat], tags });
  }
  return { glaciers, huts };
}
