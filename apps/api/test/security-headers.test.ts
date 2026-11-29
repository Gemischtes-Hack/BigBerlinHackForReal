import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { buildApp } from '../src/app.ts';
import { CONTENT_SECURITY_POLICY, registerSecurityHeaders, SECURITY_HEADERS } from '../src/security-headers.ts';

test('every API response carries the security headers', async () => {
  const app = buildApp();
  for (const url of ['/health', '/api/health', '/api/does-not-exist']) {
    const response = await app.inject({ method: 'GET', url });
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(response.headers[name], value, `${url} ${name}`);
  }
  await app.close();
});

test('the CSP allows only our scripts plus WebAssembly, and no framing', () => {
  const directives = new Map(CONTENT_SECURITY_POLICY.split('; ').map((part) => [part.split(' ')[0], part]));
  assert.equal(directives.get('script-src'), "script-src 'self' 'wasm-unsafe-eval'");
  assert.equal(directives.get('frame-ancestors'), "frame-ancestors 'none'");
  assert.equal(directives.get('object-src'), "object-src 'none'");
  assert.match(directives.get('connect-src') ?? '', /https:\/\/storage\.googleapis\.com/);
  assert.match(directives.get('worker-src') ?? '', /blob:/);
});

test('streamed responses written with reply.raw carry the headers too', async () => {
  const app = Fastify();
  registerSecurityHeaders(app);
  app.get('/stream', (_request, reply) => {
    reply.raw.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8' });
    reply.raw.end('{"type":"done"}\n');
  });
  const response = await app.inject({ method: 'GET', url: '/stream' });
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['content-security-policy'], CONTENT_SECURITY_POLICY);
  await app.close();
});

test('a header the host set on the raw response wins', async () => {
  const app = Fastify();
  app.addHook('onRequest', async (_request, reply) => {
    reply.raw.setHeader('content-security-policy', "default-src 'none'");
  });
  registerSecurityHeaders(app);
  app.get('/', async () => ({ ok: true }));
  const response = await app.inject({ method: 'GET', url: '/' });
  assert.equal(response.headers['content-security-policy'], "default-src 'none'");
  assert.equal(response.headers['x-frame-options'], 'DENY');
  await app.close();
});
