import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newUserId, type User, type UserStore } from './users.ts';

/**
 * Guest mode for a public demo (`WANDER_GUEST_MODE=1`): a visitor without a
 * session gets a fresh guest account (random id, no password) with a normal
 * session, so tours stay separate per visitor. A one-time link moves the same
 * guest to a phone. Paid calls are capped per guest, per IP and in total.
 */
export interface HandoffStore {
  issue(tokenHash: string, userId: string, expiresAt: number): void | Promise<void>;
  /** Marks the token used and answers its account; undefined when unknown, used or expired. */
  redeem(tokenHash: string, now: number): string | undefined | Promise<string | undefined>;
}

export interface GuestOptions {
  handoffs: HandoffStore;
  /** Deletes guest accounts (and with them their tours) created before the cutoff; answers how many. */
  removeGuestsBefore?: (cutoff: string) => number | Promise<number>;
  sessionTtlMs?: number;
  maxAgeMs?: number;
  handoffTtlMs?: number;
  /** New guests per IP and hour. */
  maxPerIp?: number;
  limits?: Partial<SpendLimits>;
  /** Origin for handoff links (WANDER_PUBLIC_URL); default: the request's host. */
  publicUrl?: string;
}

export interface SpendLimits {
  planningPerGuestHour: number;
  planningPerIpHour: number;
  planningPerDay: number;
  gearPerGuestHour: number;
  gearPerDay: number;
  voicePerGuestHour: number;
  voicePerDay: number;
}

/**
 * A venue shares one IP (jury and builders on one Wi-Fi), so per-IP caps stay high; the daily totals are the
 * real cost protection. Per-IP values can be set with GUEST_CREATE_PER_IP_HOUR and PLANNING_PER_IP_HOUR.
 */
const DEFAULT_LIMITS: SpendLimits = {
  planningPerGuestHour: 20,
  planningPerIpHour: envNumber('PLANNING_PER_IP_HOUR', 100),
  planningPerDay: envNumber('PLANNING_PER_DAY', 80),
  gearPerGuestHour: 5,
  gearPerDay: 150,
  voicePerGuestHour: 10,
  voicePerDay: 400,
};

function envNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** The day's planning budget (Gemini) is a hard cap; everything offline keeps working. */
export const DAILY_PLANNING_MESSAGE = "The demo's planning budget for today is used up. Saved tours, the map and the companion keep working.";

/** Shown when one network made too many new guests; never a "session expired". */
export const GUEST_LIMIT_MESSAGE = 'Too many new visitors from this network right now. Please try again in a few minutes.';

const HOUR = 60 * 60_000;
export const GUEST_EMAIL_DOMAIN = 'guest.invalid';
export const HANDOFF_PATH = '/api/auth/handoff';
/** Deep link for the QR on the poster: a guest lands in the companion on the Kesch-Trek, stage 2. */
export const TRY_PATH = '/try';
export const TRY_TARGET = '/?try=1&tour=kesch&stage=2#/unterwegs/kesch';
/** Entry for real accounts: the sign-in page (create an account there, SMS code); never makes a guest. */
export const APP_PATH = '/app';

export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

export function newGuest(now: number): User {
  const id = newUserId();
  // No password hash: the account can only be reached through its session or a handoff link.
  return { id, email: `guest-${id.slice(0, 8).toLowerCase()}@${GUEST_EMAIL_DOMAIN}`, passwordHash: '', phone: '', createdAt: new Date(now).toISOString(), guest: true };
}

export class MemoryHandoffStore implements HandoffStore {
  private readonly tokens = new Map<string, { userId: string; expiresAt: number }>();
  issue(tokenHash: string, userId: string, expiresAt: number): void {
    this.tokens.set(tokenHash, { userId, expiresAt });
  }
  redeem(tokenHash: string, now: number): string | undefined {
    const found = this.tokens.get(tokenHash);
    this.tokens.delete(tokenHash);
    return found && found.expiresAt > now ? found.userId : undefined;
  }
}

/** Fixed windows keyed by name; enough for one process (the hosted wrapper adds per-instance IP limits). */
class Windows {
  private readonly counts = new Map<string, { count: number; until: number }>();
  private readonly now: () => number;
  constructor(now: () => number) {
    this.now = now;
  }
  /** Seconds to wait when `key` already used `limit` in its window, else counts the call and answers 0. */
  take(key: string, limit: number, windowMs: number): number {
    const at = this.now();
    const entry = this.counts.get(key);
    if (!entry || entry.until <= at) {
      this.counts.set(key, { count: 1, until: at + windowMs });
      return 0;
    }
    if (entry.count >= limit) return Math.ceil((entry.until - at) / 1000);
    entry.count += 1;
    return 0;
  }
  sweep(): void {
    const at = this.now();
    for (const [key, entry] of this.counts) if (entry.until <= at) this.counts.delete(key);
  }
}

export interface GuestHelpers {
  users: UserStore;
  now: () => number;
  sessionUser: (request: FastifyRequest) => Promise<{ user: User } | null>;
  /** Sets the session cookie for `userId`; without `ttlMs` the normal session length. */
  signIn: (request: FastifyRequest, reply: FastifyReply, userId: string, ttlMs?: number) => void;
  page: (reply: FastifyReply, status: number, message: string) => FastifyReply;
}

const wait = (seconds: number) => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes >= 60 ? `${Math.ceil(minutes / 60)} h` : `${minutes} min`;
};

export function registerGuest(app: FastifyInstance, options: GuestOptions, helpers: GuestHelpers) {
  const { users, now } = helpers;
  const sessionTtl = options.sessionTtlMs ?? 48 * HOUR;
  const maxAge = options.maxAgeMs ?? 48 * HOUR;
  const handoffTtl = options.handoffTtlMs ?? 10 * 60_000;
  const maxPerIp = options.maxPerIp ?? envNumber('GUEST_CREATE_PER_IP_HOUR', 400);
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const windows = new Windows(now);

  if (options.removeGuestsBefore) {
    const remove = options.removeGuestsBefore;
    const sweep = () => void Promise.resolve(remove(new Date(now() - maxAge).toISOString()))
      .then((count) => count && console.log(`[guest] removed ${count} guest accounts older than ${maxAge / HOUR} h`))
      .catch(() => console.error('[guest] cleanup failed'));
    sweep();
    setInterval(() => { sweep(); windows.sweep(); }, HOUR).unref();
  }

  /** A fresh guest with a session, or the seconds to wait when this IP made too many. */
  async function createGuest(request: FastifyRequest, reply: FastifyReply): Promise<User | number> {
    const waitSeconds = windows.take(`guest:${request.ip}`, maxPerIp, HOUR);
    if (waitSeconds) return waitSeconds;
    const guest = newGuest(now());
    await users.add(guest);
    helpers.signIn(request, reply, guest.id, sessionTtl);
    return guest;
  }

  /** Paid calls: planning (Gemini), gear check (Tavily), briefing and read-aloud (Gradium). */
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' && !/\/briefing$/.test(request.url.split('?')[0] ?? '')) return;
    const path = (request.url.split('?')[0] ?? '').replace(/^\/api(?=\/)/, '');
    const account = request.account;
    const guest = account?.guest ? account.id : undefined;
    const checks: Array<[string, number, number, string]> = [];
    if (request.method === 'POST' && /^\/planning\/(plan|replan)$/.test(path)) {
      if (guest) checks.push([`plan:${guest}`, limits.planningPerGuestHour, HOUR, `${limits.planningPerGuestHour} route plans per hour`]);
      checks.push([`plan-ip:${request.ip}`, limits.planningPerIpHour, HOUR, `${limits.planningPerIpHour} route plans per hour from this network`]);
      checks.push(['plan-day', limits.planningPerDay, 24 * HOUR, DAILY_PLANNING_MESSAGE]);
    } else if (request.method === 'POST' && /^\/supplies\/gear/.test(path)) {
      if (guest) checks.push([`gear:${guest}`, limits.gearPerGuestHour, HOUR, `${limits.gearPerGuestHour} gear checks per hour`]);
      checks.push(['gear-day', limits.gearPerDay, 24 * HOUR, 'gear checks for today on this demo']);
    } else if (/^\/voice\/speak/.test(path) || /^\/tours\/[^/]+\/briefing$/.test(path)) {
      if (guest) checks.push([`voice:${guest}`, limits.voicePerGuestHour, HOUR, `${limits.voicePerGuestHour} spoken briefings per hour`]);
      checks.push(['voice-day', limits.voicePerDay, 24 * HOUR, 'spoken briefings for today on this demo']);
    }
    for (const [key, limit, windowMs, what] of checks) {
      const seconds = windows.take(key, limit, windowMs);
      if (!seconds) continue;
      return reply.code(429).header('retry-after', String(seconds)).header('cache-control', 'no-store').send({
        error: 'limit',
        message: what === DAILY_PLANNING_MESSAGE ? what : `This free demo allows ${what}. Please try again in ${wait(seconds)}.`,
        retryAfterSeconds: seconds,
      });
    }
  });

  app.get(TRY_PATH, async (_request, reply) => reply.redirect(TRY_TARGET, 302));
  // A signed-in real account goes straight on from the sign-in page; everyone else signs in or registers.
  app.get(APP_PATH, async (_request, reply) => reply.redirect('/api/auth/login', 302));

  /** One-time link for the same account on another device; valid for 10 minutes. */
  app.post(HANDOFF_PATH, async (request, reply) => {
    const found = await helpers.sessionUser(request);
    if (!found) return reply.code(401).header('cache-control', 'no-store').send({ error: 'unauthenticated' });
    const token = randomBytes(24).toString('base64url');
    const expiresAt = now() + handoffTtl;
    await options.handoffs.issue(hashToken(token), found.user.id, expiresAt);
    // Behind a proxy (Cloud Run) the request arrives as http; the public origin is https unless local.
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(request.host);
    const origin = options.publicUrl?.replace(/\/+$/, '') ?? `${local ? request.protocol : 'https'}://${request.host}`;
    return reply.header('cache-control', 'no-store').send({ url: `${origin}${HANDOFF_PATH}/${token}`, expiresAt: new Date(expiresAt).toISOString() });
  });

  app.get<{ Params: { token: string } }>(`${HANDOFF_PATH}/:token`, async (request, reply) => {
    const token = request.params.token;
    const userId = /^[A-Za-z0-9_-]{20,64}$/.test(token) ? await options.handoffs.redeem(hashToken(token), now()) : undefined;
    const user = userId ? await users.byId(userId) : undefined;
    if (!user) return helpers.page(reply, 410, 'This link has expired or was already used. Open "Continue on your phone" again on the other device.');
    helpers.signIn(request, reply, user.id, user.guest ? sessionTtl : undefined);
    return reply.header('cache-control', 'no-store').redirect('/#/', 303);
  });

  return { createGuest };
}
