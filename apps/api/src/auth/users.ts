import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** A signed-up account. The phone number is the confirmed second factor (digits, international, no +). */
export interface User {
  id: string;
  email: string;
  passwordHash: string;
  phone: string;
  createdAt: string;
  /** Guest mode: made on the first visit, no password, removed after 48 h. */
  guest?: boolean;
}

export interface UserStore {
  byEmail(email: string): User | undefined | Promise<User | undefined>;
  byId(id: string): User | undefined | Promise<User | undefined>;
  add(user: User): void | Promise<void>;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
/** `+49 170 1234567`, `0049…` → `491701234567`. */
export const normalizePhone = (phone: string) => phone.replace(/[\s()+\-/.]/g, '').replace(/^00/, '');
export const newUserId = () => randomBytes(12).toString('base64url');

export class MemoryUserStore implements UserStore {
  protected users = new Map<string, User>();

  byEmail(email: string): User | undefined {
    const wanted = normalizeEmail(email);
    for (const user of this.users.values()) if (user.email === wanted) return user;
    return undefined;
  }

  byId(id: string): User | undefined {
    return this.users.get(id);
  }

  add(user: User): void {
    if (this.byEmail(user.email)) throw new Error('email-taken');
    this.users.set(user.id, { ...user, email: normalizeEmail(user.email) });
  }
}

/** One JSON file, rewritten atomically on every sign-up. Enough for a single API process. */
export class JsonUserStore extends MemoryUserStore {
  private readonly path: string;

  constructor(path: string) {
    super();
    this.path = path;
    try {
      for (const user of JSON.parse(readFileSync(path, 'utf8')) as User[]) this.users.set(user.id, user);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  override add(user: User): void {
    super.add(user);
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify([...this.users.values()], null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}
