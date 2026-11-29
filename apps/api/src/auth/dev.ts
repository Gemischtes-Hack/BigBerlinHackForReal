import { randomBytes } from 'node:crypto';
import { hashPassword } from './password.ts';
import { newUserId, type UserStore } from './users.ts';
import type { Verifier } from './vonage.ts';

/**
 * Local test mode (`WANDER_DEV=1`, loopback only). No SMS is sent: every
 * challenge accepts DEV_CODE, and the code is printed to the API terminal.
 */
export const DEV_CODE = '000000';

export const TEST_USER = { email: 'test@wander.local', password: 'wander-test', phone: '491700000000' } as const;

/**
 * The per-address limit on code requests protects the SMS budget. Local test
 * mode sends no SMS, and every browser and test run on the machine shares
 * 127.0.0.1, so it does not apply there. Password and code attempts stay limited.
 */
export const DEV_MAX_CODE_REQUESTS = Number.POSITIVE_INFINITY;

export function devVerifier(log: (line: string) => void = console.log): Verifier {
  const open = new Set<string>();
  return {
    async start(phone) {
      const requestId = randomBytes(9).toString('base64url');
      open.add(requestId);
      log(`[testmodus] SMS an +${phone} nicht gesendet. Code: ${DEV_CODE}`);
      return { ok: true, requestId };
    },
    async check(requestId, code) {
      if (!open.has(requestId)) return { ok: false, reason: 'expired' };
      if (code !== DEV_CODE) return { ok: false, reason: 'invalid' };
      open.delete(requestId);
      return { ok: true };
    },
  };
}

/** Creates the documented test account once; an existing one is left untouched. */
export function seedTestUser(users: UserStore): void | Promise<void> {
  const existing = users.byEmail(TEST_USER.email);
  const seed = () => users.add({
    id: newUserId(),
    email: TEST_USER.email,
    passwordHash: hashPassword(TEST_USER.password),
    phone: TEST_USER.phone,
    createdAt: new Date().toISOString(),
  });
  if (existing instanceof Promise) return existing.then((user) => user ? undefined : seed());
  return existing ? undefined : seed();
}

export const isLoopback = (host: string) => /^(localhost|127\.0\.0\.1|::1|\[::1\])$/.test(host);
