/**
 * Static host for acceptance tests: serves the built app and a switchable set
 * of packs, and can break individual responses the way a mountain connection
 * or a failing provider would.
 */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server, ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { extname, join, normalize, resolve } from 'node:path';

import { SECURITY_HEADERS } from '../../../api/src/security-headers.ts';

export type Fault =
  /** Send half of the body, then cut the connection. */
  | 'drop'
  /** Same length, different bytes. */
  | 'corrupt'
  /** Accept the request and never answer. */
  | 'stall'
  /** Provider outage. */
  | 503;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

export class TestServer {
  /** Decides per request path whether to break the response. */
  fault: (pathname: string) => Fault | undefined = () => undefined;
  readonly requests: string[] = [];
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();
  private port = 0;
  private readonly distDir: string;
  private packsDir: string;

  constructor(distDir: string, packsDir: string) {
    this.distDir = distDir;
    this.packsDir = packsDir;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  get running(): boolean {
    return this.server !== undefined;
  }

  usePacks(dir: string): void {
    this.packsDir = dir;
  }

  /** Starts on a free port the first time and on the same port afterwards, so the origin and its storage stay the same. */
  async start(): Promise<void> {
    const server = createServer((request, response) => {
      void this.handle(new URL(request.url ?? '/', 'http://localhost').pathname, response);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(this.port, '127.0.0.1', done);
    });
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }

  /** Takes the host away, including open connections. */
  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((done) => server.close(() => done()));
  }

  private async handle(pathname: string, response: ServerResponse): Promise<void> {
    this.requests.push(pathname);
    const relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, '');
    const root = relative.startsWith('packs/') ? resolve(this.packsDir, '..') : this.distDir;
    const file = join(root, relative === '' ? 'index.html' : relative);
    if (!file.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }

    const fault = this.fault(pathname);
    if (fault === 'stall') return;
    if (fault === 503) {
      response.writeHead(503, { 'content-type': 'text/plain' }).end('Service Unavailable');
      return;
    }

    let size: number;
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      size = info.size;
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not Found');
      return;
    }
    // The hosted headers, CSP included, so a blocked request fails here too.
    const headers = { ...SECURITY_HEADERS, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': String(size), 'cache-control': 'no-cache' };

    if (fault === 'drop') {
      const body = await readFile(file);
      response.writeHead(200, headers);
      response.write(body.subarray(0, Math.floor(body.length / 2)), () => response.socket?.destroy());
      return;
    }
    if (fault === 'corrupt') {
      const body = await readFile(file);
      body[Math.floor(body.length / 2)]! ^= 0xff;
      response.writeHead(200, headers).end(body);
      return;
    }
    response.writeHead(200, headers);
    createReadStream(file).pipe(response);
  }
}
