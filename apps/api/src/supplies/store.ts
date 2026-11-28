import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ProfileDocument } from '@wander/supplies';

/** Profile and "Mein Gear" per account id. */
export interface ProfileStore {
  get(userId: string): ProfileDocument;
  put(userId: string, document: ProfileDocument): void;
}

export class MemoryProfileStore implements ProfileStore {
  protected docs = new Map<string, ProfileDocument>();

  get(userId: string): ProfileDocument {
    return this.docs.get(userId) ?? { profile: {}, gear: [] };
  }

  put(userId: string, document: ProfileDocument): void {
    this.docs.set(userId, document);
  }
}

/**
 * One JSON file (`apps/api/data/profiles.json`, gitignored), rewritten
 * atomically with mode 0600 on every change. Enough for a single API process.
 */
export class JsonProfileStore extends MemoryProfileStore {
  private readonly path: string;

  constructor(path: string) {
    super();
    this.path = path;
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, ProfileDocument>;
      for (const [id, doc] of Object.entries(raw)) this.docs.set(id, doc);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  override put(userId: string, document: ProfileDocument): void {
    super.put(userId, document);
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.docs), null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
  }
}
