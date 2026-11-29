import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { BETA_ACCESS_PATH } from './beta.ts';
import { hashPassword, verifyPassword } from './password.ts';
import { CHALLENGE_COOKIE, SESSION_COOKIE, cookie, parseCookies, readSession, signSession } from './session.ts';
import { newUserId, normalizeEmail, normalizePhone, type User, type UserStore } from './users.ts';
import type { Verifier } from './vonage.ts';
import { PUBLIC_SHARE_PATH } from '../share/public.ts';
import { codePage, loginPage, logoutPage, maskPhone, messagePage, registerPage, type PageContext } from './pages.ts';
import { registerGuest, type GuestOptions } from './guest.ts';

export interface AuthOptions {
  users: UserStore;
  sessionSecret: string;
  verifier: Verifier;
  /** Test mode banner displayed behind beta admission when hosted. */
  devHint?: string;
  skipCodeForUserId?: string;
  now?: () => number;
  sessionTtlMs?: number;
  challengeTtlMs?: number;
  maxCodeAttempts?: number;
  maxPasswordAttempts?: number;
  /** Code requests (SMS) per IP and window; sign-up is open, so this caps SMS cost. */
  maxCodeRequests?: number;
  windowMs?: number;
  /** Guest mode (public demo): visitors without a session get a guest account; see guest.ts. */
  guest?: GuestOptions;
}

/** What a successful code check completes: a sign-in to an existing account or a pending sign-up. */
type Pending = { kind: 'login'; userId: string } | { kind: 'register'; email: string; passwordHash: string; phone: string };

interface Challenge {
  requestId: string;
  expiresAt: number;
  attempts: number;
  phone: string;
  pending: Pending;
}

/** Paths reachable without a session: health and the account flow. */
const PUBLIC = [/^\/health$/, /^\/api\/auth\//];
/** The signed-in account as later routes see it (`request.account`); null on public paths or without auth. */
export interface RequestAccount {
  id: string;
  email: string;
  guest?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    account: RequestAccount | null;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;
/** Compared against when the e-mail is unknown, so a miss costs the same scrypt time as a hit. */
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));

/**
 * Accounts (e-mail + password), Vonage second factor on the account's phone,
 * and a short-lived HttpOnly session bound to the account. Every other route
 * (API and hosted pages) is checked in one onRequest hook.
 */
export function registerAuth(app: FastifyInstance, options: AuthOptions): void {
  const { users } = options;
  const now = options.now ?? Date.now;
  const sessionTtl = options.sessionTtlMs ?? 30 * 60_000;
  const challengeTtl = options.challengeTtlMs ?? 5 * 60_000;
  const maxCodeAttempts = options.maxCodeAttempts ?? 3;
  const maxPasswordAttempts = options.maxPasswordAttempts ?? 5;
  const maxCodeRequests = options.maxCodeRequests ?? 5;
  const windowMs = options.windowMs ?? 15 * 60_000;
  const context: PageContext = options.devHint ? { devHint: options.devHint } : {};
  const challenges = new Map<string, Challenge>();
  const revoked = new Map<string, number>();
  const passwordFailures = new Map<string, { count: number; since: number }>();
  const codeRequests = new Map<string, { count: number; since: number }>();

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  /** Counter per IP that resets after the window. */
  const counter = (map: Map<string, { count: number; since: number }>, key: string) => {
    const record = map.get(key);
    if (record && now() - record.since > windowMs) map.delete(key);
    return {
      count: map.get(key)?.count ?? 0,
      bump: () => map.set(key, { count: (map.get(key)?.count ?? 0) + 1, since: map.get(key)?.since ?? now() }),
      clear: () => map.delete(key),
    };
  };

  const secure = (request: FastifyRequest) => request.protocol === 'https' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(request.host);
  const sessionUser = async (request: FastifyRequest): Promise<{ session: { id: string; expiresAt: number }; user: User } | null> => {
    const found = readSession(options.sessionSecret, parseCookies(request.headers.cookie)[SESSION_COOKIE], now());
    if (!found || revoked.has(found.id)) return null;
    const user = await users.byId(found.userId);
    return user ? { session: found, user } : null;
  };
  const html = (reply: FastifyReply, status: number, body: string) =>
    reply.code(status).header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').send(body);

  app.decorateRequest('account', null);
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    if (path === BETA_ACCESS_PATH || PUBLIC.some((pattern) => pattern.test(path))) return;
    if (request.method === 'GET' && PUBLIC_SHARE_PATH.test(path)) return; // share-tour-plan: read-only link
    const found = await sessionUser(request);
    if (found) {
      request.account = { id: found.user.id, email: found.user.email, ...(found.user.guest ? { guest: true } : {}) };
      return;
    }
    const wantsPage = request.method === 'GET' && (request.headers.accept ?? '').includes('text/html');
    // Guest mode: pages open without a session; the app then gets its guest from /api/auth/session.
    if (wantsPage && options.guest) return;
    if (wantsPage) return reply.redirect('/api/auth/login', 302);
    return reply.code(401).header('cache-control', 'no-store').send({ error: 'unauthenticated', login: '/api/auth/login' });
  });

  const signIn = (request: FastifyRequest, reply: FastifyReply, userId: string, ttlMs = sessionTtl) => {
    const { token } = signSession(options.sessionSecret, userId, now() + ttlMs);
    reply.header('set-cookie', cookie(SESSION_COOKIE, token, Math.floor(ttlMs / 1000), secure(request)));
  };
  const guests = options.guest
    ? registerGuest(app, options.guest, { users, now, sessionUser, signIn, page: (reply, status, message) => html(reply, status, messagePage(context, message, 'Sign in')) })
    : undefined;

  app.get('/api/auth/session', async (request, reply) => {
    let found: { session: { expiresAt: number }; user: User } | null = await sessionUser(request);
    if (!found && guests) {
      const guest = await guests.createGuest(request, reply);
      if (typeof guest === 'number') {
        return reply.code(429).header('retry-after', String(guest)).header('cache-control', 'no-store')
          .send({ error: 'limit', message: 'Too many new guest visits from this network. Please try again later.', login: '/api/auth/login' });
      }
      found = { session: { expiresAt: now() + (options.guest?.sessionTtlMs ?? 48 * 60 * 60_000) }, user: guest };
    }
    if (!found) return reply.code(401).header('cache-control', 'no-store').send({ authenticated: false, login: '/api/auth/login' });
    return reply.header('cache-control', 'no-store').send({
      authenticated: true,
      user: { id: found.user.id, email: found.user.email, ...(found.user.guest ? { guest: true } : {}) },
      expiresAt: new Date(found.session.expiresAt).toISOString(),
    });
  });

  /** Sends the code and opens the challenge; the rendered page depends on the outcome. */
  async function startChallenge(
    request: FastifyRequest,
    reply: FastifyReply,
    phone: string,
    pending: Pending,
    retry: (message: string) => string,
  ) {
    const requests = counter(codeRequests, request.ip);
    if (requests.count >= maxCodeRequests) return html(reply, 429, retry('Zu viele Code-Anfragen. Bitte in einigen Minuten erneut versuchen.'));
    requests.bump();
    const started = await options.verifier.start(phone);
    if (!started.ok) {
      const text = {
        'rate-limited': 'Zu viele Code-Anfragen. Bitte in einigen Minuten erneut versuchen.',
        busy: 'Für diese Nummer läuft bereits eine Prüfung. Bitte kurz warten und es erneut versuchen.',
        'invalid-number': 'Diese Telefonnummer wird nicht akzeptiert.',
        unavailable: 'Die Code-Prüfung ist gerade nicht erreichbar. Zugang bleibt gesperrt; bitte später erneut versuchen.',
      }[started.reason];
      return html(reply, started.reason === 'rate-limited' ? 429 : started.reason === 'unavailable' ? 503 : 400, retry(text));
    }
    const id = randomBytes(18).toString('base64url');
    challenges.set(id, { requestId: started.requestId, expiresAt: now() + challengeTtl, attempts: 0, phone, pending });
    reply.header('set-cookie', cookie(CHALLENGE_COOKIE, id, Math.ceil(challengeTtl / 1000), secure(request)));
    return html(reply, 200, codePage(context, maskPhone(phone)));
  }

  app.get('/api/auth/login', async (request, reply) => {
    // A guest may sign in to a real account; only a real account is sent back to the app.
    const signedIn = await sessionUser(request);
    if (signedIn && !signedIn.user.guest) return reply.redirect('/', 303);
    return html(reply, 200, loginPage(context));
  });

  app.post<{ Body: { email?: string; password?: string } }>('/api/auth/login', async (request, reply) => {
    const failures = counter(passwordFailures, request.ip);
    const email = normalizeEmail(String(request.body?.email ?? ''));
    if (failures.count >= maxPasswordAttempts) return html(reply, 429, loginPage(context, 'Zu viele Fehlversuche. Bitte später erneut versuchen.', email));
    const user = await users.byEmail(email);
    const passwordOk = verifyPassword(String(request.body?.password ?? ''), user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordOk) {
      failures.bump();
      return html(reply, 401, loginPage(context, 'E-Mail oder Passwort falsch.', email));
    }
    failures.clear();
    if (user.id === options.skipCodeForUserId) {
      const { token } = signSession(options.sessionSecret, user.id, now() + sessionTtl);
      const cookies = [cookie(CHALLENGE_COOKIE, '', 0, secure(request)), cookie(SESSION_COOKIE, token, Math.floor(sessionTtl / 1000), secure(request))];
      return reply.header('set-cookie', cookies).redirect('/', 303);
    }
    return startChallenge(request, reply, user.phone, { kind: 'login', userId: user.id }, (text) => loginPage(context, text, email));
  });

  app.get('/api/auth/register', async (_request, reply) => html(reply, 200, registerPage(context)));

  app.post<{ Body: { email?: string; password?: string; phone?: string } }>('/api/auth/register', async (request, reply) => {
    const email = normalizeEmail(String(request.body?.email ?? ''));
    const password = String(request.body?.password ?? '');
    const rawPhone = String(request.body?.phone ?? '');
    const phone = normalizePhone(rawPhone);
    const again = (text: string) => registerPage(context, text, { email, phone: rawPhone });
    if (!EMAIL.test(email)) return html(reply, 400, again('Bitte eine gültige E-Mail-Adresse angeben.'));
    if (password.length < MIN_PASSWORD) return html(reply, 400, again(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`));
    if (!/^\d{8,15}$/.test(phone)) return html(reply, 400, again('Handynummer im internationalen Format angeben, z. B. +49 170 1234567.'));
    if (await users.byEmail(email)) return html(reply, 409, again('Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.'));
    return startChallenge(request, reply, phone, { kind: 'register', email, passwordHash: hashPassword(password), phone }, again);
  });

  app.post<{ Body: { code?: string } }>('/api/auth/code', async (request, reply) => {
    const id = parseCookies(request.headers.cookie)[CHALLENGE_COOKIE] ?? '';
    const challenge = challenges.get(id);
    const clear = cookie(CHALLENGE_COOKIE, '', 0, secure(request));
    if (!challenge || challenge.expiresAt <= now()) {
      challenges.delete(id);
      return html(reply.header('set-cookie', clear), 410, messagePage(context, 'Code abgelaufen oder bereits verwendet.', 'Neuen Code anfordern'));
    }
    challenge.attempts += 1;
    if (challenge.attempts > maxCodeAttempts) {
      challenges.delete(id);
      return html(reply.header('set-cookie', clear), 429, messagePage(context, 'Zu viele falsche Codes.', 'Von vorn beginnen'));
    }
    const code = String(request.body?.code ?? '').trim();
    const result = /^\d{4,10}$/.test(code) ? await options.verifier.check(challenge.requestId, code) : ({ ok: false, reason: 'invalid' } as const);
    if (!result.ok) {
      if (result.reason === 'invalid' && challenge.attempts < maxCodeAttempts) return html(reply, 401, codePage(context, maskPhone(challenge.phone), 'Code falsch.'));
      challenges.delete(id);
      const text = {
        invalid: 'Zu viele falsche Codes.',
        expired: 'Code abgelaufen oder bereits verwendet.',
        'rate-limited': 'Zu viele Prüfversuche.',
        unavailable: 'Die Code-Prüfung ist gerade nicht erreichbar. Zugang bleibt gesperrt.',
      }[result.reason];
      const status = result.reason === 'expired' ? 410 : result.reason === 'unavailable' ? 503 : 429;
      return html(reply.header('set-cookie', clear), status, messagePage(context, text, 'Von vorn beginnen'));
    }
    challenges.delete(id);
    let userId: string;
    if (challenge.pending.kind === 'register') {
      const { email, passwordHash, phone } = challenge.pending;
      // Two sign-ups for one e-mail can race; the first confirmed one wins.
      if (await users.byEmail(email)) return html(reply.header('set-cookie', clear), 409, messagePage(context, 'Für diese E-Mail gibt es schon ein Konto.', 'Anmelden'));
      userId = newUserId();
      try {
        await users.add({ id: userId, email, passwordHash, phone, createdAt: new Date(now()).toISOString() });
      } catch (error) {
        if (!(error instanceof Error) || error.message !== 'email-taken') throw error;
        return html(reply.header('set-cookie', clear), 409, messagePage(context, 'Für diese E-Mail gibt es schon ein Konto.', 'Anmelden'));
      }
    } else {
      userId = challenge.pending.userId;
    }
    const { token } = signSession(options.sessionSecret, userId, now() + sessionTtl);
    reply.header('set-cookie', [clear, cookie(SESSION_COOKIE, token, Math.floor(sessionTtl / 1000), secure(request))]);
    return reply.redirect('/', 303);
  });

  app.get('/api/auth/logout', async (request, reply) => html(reply, 200, logoutPage(context, (await sessionUser(request))?.user.email)));

  app.post('/api/auth/logout', async (request, reply) => {
    const found = readSession(options.sessionSecret, parseCookies(request.headers.cookie)[SESSION_COOKIE], now());
    if (found) revoked.set(found.id, found.expiresAt);
    for (const [key, until] of revoked) if (until <= now()) revoked.delete(key);
    reply.header('set-cookie', cookie(SESSION_COOKIE, '', 0, secure(request)));
    return reply.redirect('/api/auth/login', 303);
  });
}
