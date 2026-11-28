import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { SharedRoute } from '@wander/community';

/** Shared route snapshots. Kept apart from personal trips. */
export interface CommunityStore {
  all(): SharedRoute[];
  get(id: string): SharedRoute | undefined;
  put(route: SharedRoute): void;
  delete(id: string): boolean;
}

/**
 * One JSON file, rewritten atomically on every change. Enough for a single API
 * process; swap for SQLite when more than one process writes.
 */
export class JsonFileStore implements CommunityStore {
  private routes = new Map<string, SharedRoute>();
  private readonly path: string;

  constructor(path: string) {
    this.path = path;
    try {
      const rows = JSON.parse(readFileSync(path, 'utf8')) as SharedRoute[];
      for (const row of rows) this.routes.set(row.id, row);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  all(): SharedRoute[] {
    return [...this.routes.values()];
  }

  get(id: string): SharedRoute | undefined {
    return this.routes.get(id);
  }

  put(route: SharedRoute): void {
    this.routes.set(route.id, route);
    this.flush();
  }

  delete(id: string): boolean {
    const existed = this.routes.delete(id);
    if (existed) this.flush();
    return existed;
  }

  private flush(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.all(), null, 2));
    renameSync(tmp, this.path);
  }
}
