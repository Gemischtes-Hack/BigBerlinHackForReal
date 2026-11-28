import type { FastifyInstance } from 'fastify';
import { parseTour, type SourcePermission } from '@wander/contracts';
import { mapCorridor } from '@wander/offline';

const MAX_TILE_BYTES = 512 * 1024;

function tileSource(env: NodeJS.ProcessEnv) {
  const template = env['OFFLINE_MAP_TILE_URL'];
  const attribution = env['OFFLINE_MAP_ATTRIBUTION'];
  const license = env['OFFLINE_MAP_LICENSE'];
  const termsUrl = env['OFFLINE_MAP_TERMS_URL'];
  if (!template || !attribution || !license || !termsUrl || !['{z}', '{x}', '{y}'].every((part) => template.includes(part))) return null;
  const url = URL.parse(template.replaceAll(/\{[zxy]\}/g, '1'));
  if (!url || !['http:', 'https:'].includes(url.protocol) || /(?:^|\.)(?:openstreetmap|opentopomap)\.org$/i.test(url.hostname)) return null;
  const terms = URL.parse(termsUrl);
  if (!terms || !['http:', 'https:'].includes(terms.protocol)) return null;
  const permission: SourcePermission = {
    providerId: 'wander-basemap',
    providerName: 'Einfach',
    attribution,
    license,
    termsUrl,
    offlineUse: 'permitted',
  };
  return { template, permission };
}

export function registerMapRoutes(app: FastifyInstance, env = process.env, retrieve = fetch): void {
  const source = tileSource(env);
  let active = 0;
  app.post<{ Body: { tour?: unknown } }>('/maps/offline-plan', { bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    if (!source) return reply.code(503).send({ error: 'Für geplante Touren ist noch keine lizenzierte Offline-Karte konfiguriert.' });
    const parsed = parseTour(request.body?.tour);
    if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'Tour nicht lesbar' });
    const corridor = mapCorridor(parsed.tour);
    if (!corridor) return reply.code(422).send({ error: 'Diese Route deckt ein zu großes Gebiet für den Kartendownload ab.' });
    return { ...corridor, permission: source.permission, maxBytes: corridor.tiles.length * MAX_TILE_BYTES };
  });

  app.get<{ Params: { z: string; x: string; y: string } }>('/maps/base/:z/:x/:y', async (request, reply) => {
    if (!source) return reply.code(503).send();
    const values = [request.params.z, request.params.x, request.params.y];
    if (values.some((value) => !/^\d{1,5}$/.test(value))) return reply.code(404).send();
    const [z, x, y] = values.map(Number) as [number, number, number];
    if (z < 6 || z > 14 || x >= 2 ** z || y >= 2 ** z) return reply.code(404).send();
    if (active >= 16) return reply.header('retry-after', '2').code(429).send();
    active++;
    try {
      const url = source.template.replaceAll('{z}', String(z)).replaceAll('{x}', String(x)).replaceAll('{y}', String(y));
      const response = await retrieve(url, { signal: AbortSignal.timeout(9000), redirect: 'error' });
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png' || !response.body) return reply.code(502).send();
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
      const image = Buffer.concat(chunks);
      if (!image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
          image.length < 24 || image.readUInt32BE(16) !== 256 || image.readUInt32BE(20) !== 256) return reply.code(502).send();
      return reply.type('image/png').header('cache-control', 'private, max-age=3600').send(image);
    } catch {
      return reply.code(502).send();
    } finally {
      active--;
    }
  });
}
