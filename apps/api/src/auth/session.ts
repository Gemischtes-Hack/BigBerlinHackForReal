import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'wander_session';
export const CHALLENGE_COOKIE = 'wander_challenge';

export interface Session {
  id: string;
  userId: string;
  expiresAt: number;
}

/** Token: `<id>.<userId>.<expiresAtMs>.<hmac>`. Stateless apart from the logout denylist. */
export function signSession(secret: string, userId: string, expiresAt: number): { id: string; token: string } {
  if (!/^[A-Za-z0-9_-]+$/.test(userId)) throw new Error('invalid user id');
  const id = randomBytes(12).toString('base64url');
  const body = `${id}.${userId}.${expiresAt}`;
  return { id, token: `${body}.${mac(secret, body)}` };
}

export function readSession(secret: string, token: string | undefined, now: number): Session | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [id, userId, exp, sig] = parts as [string, string, string, string];
  const expected = Buffer.from(mac(secret, `${id}.${userId}.${exp}`));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return { id, userId, expiresAt };
}

function mac(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    try {
      out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // Ignore an individual malformed cookie.
    }
  }
  return out;
}

export function cookie(name: string, value: string, maxAgeSeconds: number, secure: boolean): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
