import type { FastifyInstance } from 'fastify';
import { parseTour, type SourcePermission } from '@wander/contracts';
import { mapCorridor } from '@wander/offline';

const MAX_TILE_BYTES = 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 50_000_000;
const OPENFREEMAP = 'https://tiles.openfreemap.org/planet';
const USER_AGENT = 'Wander-BigBerlinHack/1.0 (route map downloads)';
const vectorType = 'application/vnd.mapbox-vector-tile';
const openFreeMapPermission: SourcePermission = {
  providerId: 'openfreemap',
  providerName: 'OpenFreeMap',
  attribution: 'OpenFreeMap · © OpenMapTiles · © OpenStreetMap-Mitwirkende',
  license: 'ODbL 1.0 (OpenStreetMap) · CC BY 4.0 (OpenMapTiles)',
  termsUrl: 'https://openfreemap.org/tos/',
  offlineUse: 'permitted',
};

function rasterSource(env: NodeJS.ProcessEnv) {
  const template = env['OFFLINE_MAP_TILE_URL'];
  const attribution = env['OFFLINE_MAP_ATTRIBUTION'];
  const license = env['OFFLINE_MAP_LICENSE'];
  const termsUrl = env['OFFLINE_MAP_TERMS_URL'];
  if (!template || !attribution || !license || !termsUrl || !['{z}', '{x}', '{y}'].every((part) => template.includes(part))) return null;
  const url = URL.parse(template.replaceAll(/\{[zxy]\}/g, '1'));
  const terms = URL.parse(termsUrl);
  if (!url || !terms || !['http:', 'https:'].includes(url.protocol) || !['http:', 'https:'].includes(terms.protocol) ||
      /(?:^|\.)(?:openstreetmap|opentopomap)\.org$/i.test(url.hostname)) return null;
  const permission: SourcePermission = { providerId: 'wander-basemap', providerName: 'Einfach', attribution, license, termsUrl, offlineUse: 'permitted' };
  return { template, permission };
}

export function registerMapRoutes(app: FastifyInstance, env = process.env, retrieve = fetch): void {
  const raster = rasterSource(env);
  let tileJson: { expires: number; template: Promise<string> } | undefined;
  const sourceTemplate = () => {
    if (raster) return Promise.resolve(raster.template);
    if (tileJson && tileJson.expires > Date.now()) return tileJson.template;
    const template = retrieve(OPENFREEMAP, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(6000), redirect: 'error' }).then(async (response) => {
      if (!response.ok) throw new Error('OpenFreeMap TileJSON unavailable');
      const body = await response.json() as { tiles?: string[] };
      const url = body.tiles?.[0];
      if (typeof url !== 'string' || !/^https:\/\/tiles\.openfreemap\.org\/planet\/[\w-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(url)) throw new Error('Unexpected OpenFreeMap tile URL');
      return url;
    }).catch((error: unknown) => { tileJson = undefined; throw error; });
    tileJson = { template, expires: Date.now() + 3_600_000 };
    return template;
  };

  let active = 0;
  app.post<{ Body: { tour?: unknown } }>('/maps/offline-plan', { bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    const parsed = parseTour(request.body?.tour);
    if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'Tour nicht lesbar' });
    const corridor = mapCorridor(parsed.tour);
    if (!corridor) return reply.code(422).send({ error: 'Diese Route deckt ein zu großes Gebiet für den Kartendownload ab.' });
    return {
      ...corridor, format: raster ? 'raster' : 'vector', permission: raster?.permission ?? openFreeMapPermission,
      maxBytes: Math.min(MAX_DOWNLOAD_BYTES, corridor.tiles.length * MAX_TILE_BYTES),
    };
  });

  app.get<{ Params: { z: string; x: string; y: string } }>('/maps/base/:z/:x/:y', async (request, reply) => {
    const values = [request.params.z, request.params.x, request.params.y];
    if (values.some((value) => !/^\d{1,5}$/.test(value))) return reply.code(404).send();
    const [z, x, y] = values.map(Number) as [number, number, number];
    if (z < 6 || z > 14 || x >= 2 ** z || y >= 2 ** z) return reply.code(404).send();
    if (active >= 4) return reply.header('retry-after', '1').code(429).send();
    active++;
    try {
      const url = (await sourceTemplate()).replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
      const response = await retrieve(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(9000), redirect: 'error' });
      if (!raster && response.status === 204) return reply.code(204).send();
      const content = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !response.body || (raster ? content !== 'image/png' : ![vectorType, 'application/x-protobuf', 'application/octet-stream'].includes(content ?? ''))) return reply.code(502).send();
      const chunks: Buffer[] = [];
      let size = 0;
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_TILE_BYTES) {
            await reader.cancel();
            return reply.code(502).send();
          }
          chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      const tile = Buffer.concat(chunks);
      if (raster && (!tile.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
          tile.length < 24 || tile.readUInt32BE(16) !== 256 || tile.readUInt32BE(20) !== 256)) return reply.code(502).send();
      if (!raster && tile.length === 0) return reply.code(204).send();
      return reply.type(raster ? 'image/png' : vectorType).header('cache-control', 'private, max-age=3600').send(tile);
    } catch {
      return reply.code(502).send();
    } finally {
      active--;
    }
  });
}
