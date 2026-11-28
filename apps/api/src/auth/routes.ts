import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { verifyPassword } from './password.ts';
import { CHALLENGE_COOKIE, SESSION_COOKIE, cookie, parseCookies, readSession, signSession } from './session.ts';
import type { Verifier } from './vonage.ts';
import { codePage, loginPage, logoutPage, messagePage } from './pages.ts';

export interface AuthOptions {
  passwordHash: string;
  sessionSecret: string;
  verifier: Verifier;
  now?: () => number;
  sessionTtlMs?: number;
  challengeTtlMs?: number;
  maxCodeAttempts?: number;
  maxPasswordAttempts?: number;
  passwordWindowMs?: number;
}

interface Challenge {
  requestId: string;
  expiresAt: number;
  attempts: number;
}

/** Paths reachable without a session: health, the sign-in flow and the shell's install assets. */
const PUBLIC = [/^\/health$/, /^\/api\/auth\//];

/**
 * Password gate, Vonage second factor and a short-lived HttpOnly session.
 * Every other route (API and hosted pages) is checked in one onRequest hook.
 */
export function registerAuth(app: FastifyInstance, options: AuthOptions): void {
  const now = options.now ?? Date.now;
  const sessionTtl = options.sessionTtlMs ?? 30 * 60_000;
  const challengeTtl = options.challengeTtlMs ?? 5 * 60_000;
  const maxCodeAttempts = options.maxCodeAttempts ?? 3;
  const maxPasswordAttempts = options.maxPasswordAttempts ?? 5;
  const passwordWindow = options.passwordWindowMs ?? 15 * 60_000;
  const challenges = new Map<string, Challenge>();
  const revoked = new Map<string, number>();
  const failures = new Map<string, { count: number; since: number }>();

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  const secure = (request: FastifyRequest) => request.protocol === 'https' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(request.host);
  const session = (request: FastifyRequest) => {
    const found = readSession(options.sessionSecret, parseCookies(request.headers.cookie)[SESSION_COOKIE], now());
    return found && !revoked.has(found.id) ? found : null;
  };
  const html = (reply: FastifyReply, status: number, body: string) =>
    reply.code(status).header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').send(body);

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    if (PUBLIC.some((pattern) => pattern.test(path))) return;
    if (session(request)) return;
    const wantsPage = request.method === 'GET' && (request.headers.accept ?? '').includes('text/html');
    if (wantsPage) return reply.redirect('/api/auth/login', 302);
    return reply.code(401).header('cache-control', 'no-store').send({ error: 'unauthenticated', login: '/api/auth/login' });
  });

  app.get('/api/auth/session', async (request, reply) => {
    const found = session(request);
    if (!found) return reply.code(401).send({ authenticated: false, login: '/api/auth/login' });
    return { authenticated: true, expiresAt: new Date(found.expiresAt).toISOString() };
  });

  app.get('/api/auth/login', async (_request, reply) => html(reply, 200, loginPage()));

  app.post<{ Body: { password?: string; phone?: string } }>('/api/auth/login', async (request, reply) => {
    const key = request.ip;
    const record = failures.get(key);
    if (record && now() - record.since > passwordWindow) failures.delete(key);
    const current = failures.get(key);
    if (current && current.count >= maxPasswordAttempts) return html(reply, 429, loginPage('Zu viele Fehlversuche. Bitte später erneut versuchen.'));
    const password = String(request.body?.password ?? '');
    const phone = String(request.body?.phone ?? '').replace(/[\s()+\-/]/g, '').replace(/^00/, '');
    if (!verifyPassword(password, options.passwordHash)) {
      failures.set(key, { count: (current?.count ?? 0) + 1, since: current?.since ?? now() });
      return html(reply, 401, loginPage('Passwort falsch.'));
    }
    if (!/^\d{8,15}$/.test(phone)) return html(reply, 400, loginPage('Telefonnummer im internationalen Format angeben, z. B. +49 170 1234567.'));
    const started = await options.verifier.start(phone);
    if (!started.ok) {
      const text = {
        'rate-limited': 'Zu viele Code-Anfragen. Bitte in einigen Minuten erneut versuchen.',
        busy: 'Für diese Nummer läuft bereits eine Prüfung. Bitte kurz warten und erneut anmelden.',
        'invalid-number': 'Diese Telefonnummer wird nicht akzeptiert.',
        unavailable: 'Die Code-Prüfung ist gerade nicht erreichbar. Zugang bleibt gesperrt; bitte später erneut versuchen.',
      }[started.reason];
      return html(reply, started.reason === 'rate-limited' ? 429 : started.reason === 'unavailable' ? 503 : 400, loginPage(text));
    }
    failures.delete(key);
    const id = randomBytes(18).toString('base64url');
    challenges.set(id, { requestId: started.requestId, expiresAt: now() + challengeTtl, attempts: 0 });
    reply.header('set-cookie', cookie(CHALLENGE_COOKIE, id, Math.ceil(challengeTtl / 1000), secure(request)));
    return html(reply, 200, codePage());
  });

  app.post<{ Body: { code?: string } }>('/api/auth/code', async (request, reply) => {
    const id = parseCookies(request.headers.cookie)[CHALLENGE_COOKIE] ?? '';
    const challenge = challenges.get(id);
    const clear = cookie(CHALLENGE_COOKIE, '', 0, secure(request));
    if (!challenge || challenge.expiresAt <= now()) {
      challenges.delete(id);
      return html(reply.header('set-cookie', clear), 410, messagePage('Code abgelaufen oder bereits verwendet.', 'Neuen Code anfordern'));
    }
    challenge.attempts += 1;
    if (challenge.attempts > maxCodeAttempts) {
      challenges.delete(id);
      return html(reply.header('set-cookie', clear), 429, messagePage('Zu viele falsche Codes.', 'Neu anmelden'));
    }
    const code = String(request.body?.code ?? '').trim();
    const result = /^\d{4,10}$/.test(code) ? await options.verifier.check(challenge.requestId, code) : ({ ok: false, reason: 'invalid' } as const);
    if (!result.ok) {
      if (result.reason === 'invalid' && challenge.attempts < maxCodeAttempts) return html(reply, 401, codePage('Code falsch.'));
      challenges.delete(id);
      const text = {
        invalid: 'Zu viele falsche Codes.',
        expired: 'Code abgelaufen oder bereits verwendet.',
        'rate-limited': 'Zu viele Prüfversuche.',
        unavailable: 'Die Code-Prüfung ist gerade nicht erreichbar. Zugang bleibt gesperrt.',
      }[result.reason];
      const status = result.reason === 'expired' ? 410 : result.reason === 'unavailable' ? 503 : 429;
      return html(reply.header('set-cookie', clear), status, messagePage(text, 'Neu anmelden'));
    }
    challenges.delete(id);
    const { token } = signSession(options.sessionSecret, now() + sessionTtl);
    reply.header('set-cookie', [clear, cookie(SESSION_COOKIE, token, Math.floor(sessionTtl / 1000), secure(request))]);
    return reply.redirect('/', 303);
  });

  app.get('/api/auth/logout', async (_request, reply) => html(reply, 200, logoutPage()));

  app.post('/api/auth/logout', async (request, reply) => {
    const found = readSession(options.sessionSecret, parseCookies(request.headers.cookie)[SESSION_COOKIE], now());
    if (found) revoked.set(found.id, found.expiresAt);
    for (const [key, until] of revoked) if (until <= now()) revoked.delete(key);
    reply.header('set-cookie', cookie(SESSION_COOKIE, '', 0, secure(request)));
    return reply.redirect('/api/auth/login', 303);
  });
}
