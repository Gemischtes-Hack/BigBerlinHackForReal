import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.pbf': 'application/x-protobuf', '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.webp': 'image/webp',
};

/** Serves the built web app (behind the auth hook) for hosted demos. Unknown paths fall back to index.html. */
export function serveWeb(app: FastifyInstance, distDir: string): void {
  app.setNotFoundHandler(async (request, reply) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return reply.code(404).send({ error: 'not-found' });
    const path = normalize(decodeURIComponent(request.url.split('?')[0] ?? '/')).replace(/^(\.\.[/\\])+/, '');
    let file = join(distDir, path);
    if (!file.startsWith(distDir)) return reply.code(404).send({ error: 'not-found' });
    const info = await stat(file).catch(() => null);
    if (!info || info.isDirectory()) {
      if (extname(path) && path !== '/') return reply.code(404).send({ error: 'not-found' });
      file = join(distDir, 'index.html');
    }
    const body = await readFile(file).catch(() => null);
    if (!body) return reply.code(404).send({ error: 'not-found' });
    return reply
      .header('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
      .header('cache-control', 'no-cache')
      .send(body);
  });
}
