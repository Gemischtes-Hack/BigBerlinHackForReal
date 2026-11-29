import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** Format: `scrypt:<salt hex>:<hash hex>`. Colons avoid `$` expansion in env files. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}

export function isPasswordHash(stored: string): boolean {
  return /^scrypt:[0-9a-f]{32}:[0-9a-f]{64}$/i.test(stored);
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split(':');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}
