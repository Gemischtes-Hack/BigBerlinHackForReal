import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { betaAccessPage } from './pages.ts';
import { verifyPassword, isPasswordHash } from './password.ts';
import { cookie, parseCookies, readSession, signSession } from './session.ts';
import { PUBLIC_SHARE_PATH } from '../share/public.ts';

export const BETA_ACCESS_PATH = '/api/beta/access';
const BETA_COOKIE = '__Host-wander_beta';
const ACCESS_SECONDS = 12 * 60 * 60;
const ATTEMPT_WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 10;

export interface BetaOptions {
  passwordHash: string;
  sessionSecret: string;
  now?: () => number;
}

function destination(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\x00-\x20\x7f]/.test(value)) return '/';
  const target = new URL(value, 'https://wander.invalid');
  if (target.pathname.startsWith('//') || target.pathname === BETA_ACCESS_PATH) return '/';
  return target.pathname + target.search + target.hash;
}

export function registerBetaAccess(app: FastifyInstance, { passwordHash, sessionSecret, now = Date.now }: BetaOptions) {
  if (!isPasswordHash(passwordHash)) throw new Error('Invalid env: BETA_PASSWORD_HASH');
  const secret = createHmac('sha256', sessionSecret).update('wander-beta-access\0').update(passwordHash).digest('hex');
  const failures = new Map<string, { count: number; expiresAt: number }>();
  const page = (reply: FastifyReply, status: number, next: string, message?: string) =>
    reply.code(status).type('text/html; charset=utf-8').header('cache-control', 'no-store').send(betaAccessPage(message, next));

  app.addHook('onRequest', async (request, reply) => {
    const url = request.raw.url ?? request.url;
    const path = url.split('?')[0];
    if ((path === '/health' && request.method === 'GET') ||
        (path === BETA_ACCESS_PATH && (request.method === 'GET' || request.method === 'POST')) ||
        (request.method === 'GET' && PUBLIC_SHARE_PATH.test(path ?? ''))) return;
    const admitted = readSession(secret, parseCookies(request.headers.cookie)[BETA_COOKIE], now());
    if (admitted?.userId === 'beta') return;

    reply.header('cache-control', 'no-store');
    if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
      return reply.redirect(`${BETA_ACCESS_PATH}?next=${encodeURIComponent(destination(url))}`, 302);
    }
    return reply.code(401).send({ error: 'beta-access-required', login: BETA_ACCESS_PATH });
  });

  app.get<{ Querystring: { next?: string } }>(BETA_ACCESS_PATH, (request, reply) =>
    page(reply, 200, destination(request.query.next)));

  app.post<{ Body: { password?: unknown; next?: unknown } }>(BETA_ACCESS_PATH, { bodyLimit: 4096 }, (request, reply) => {
    const next = destination(request.body?.next);
    const at = now();
    for (const [ip, entry] of failures) {
      if (entry.expiresAt <= at) failures.delete(ip);
    }
    const attempt = failures.get(request.ip) ?? { count: 0, expiresAt: at + ATTEMPT_WINDOW_MS };
    if (attempt.count >= MAX_ATTEMPTS) {
      reply.header('retry-after', Math.ceil((attempt.expiresAt - at) / 1000));
      return page(reply, 429, next, 'Zu viele Versuche. Bitte später erneut versuchen.');
    }
    const password = request.body?.password;
    if (typeof password !== 'string' || !verifyPassword(password, passwordHash)) {
      attempt.count++;
      failures.set(request.ip, attempt);
      return page(reply, 401, next, 'Das Testerpasswort stimmt nicht.');
    }
    failures.delete(request.ip);
    const { token } = signSession(secret, 'beta', at + ACCESS_SECONDS * 1000);
    return reply.header('cache-control', 'no-store').header('set-cookie', cookie(BETA_COOKIE, token, ACCESS_SECONDS, true)).redirect(next, 303);
  });
}
