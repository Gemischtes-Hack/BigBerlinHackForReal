import type { SharedPlan } from '@wander/share';
import type { Database } from './postgres.ts';

export interface ShareMessage {
  kind: 'start' | 'arrival';
  /** Masked number; the number itself stays in the profile. */
  to: string;
  text: string;
  segments: number;
  mode: 'dry-run' | 'live';
  status: 'dry-run' | 'sent' | 'failed';
  at: string;
  error?: string;
}

export interface ShareRecord {
  /** SHA-256 of the link token; the token itself is never stored. */
  tokenHash: string;
  accountId: string;
  tourId: string;
  plan: SharedPlan;
  createdAt: string;
  expiresAt: string;
  checkedInAt: string | null;
  revokedAt: string | null;
  messages: ShareMessage[];
}

type Changes = Partial<Pick<ShareRecord, 'checkedInAt' | 'revokedAt' | 'messages'>>;

export interface ShareStore {
  /** Stores a new share and ends earlier ones for the same tour. */
  create(record: ShareRecord): Promise<void>;
  byToken(tokenHash: string): Promise<ShareRecord | undefined>;
  /** The newest share of a tour that is neither revoked nor expired. */
  active(accountId: string, tourId: string, now: string): Promise<ShareRecord | undefined>;
  update(tokenHash: string, changes: Changes): Promise<void>;
}

export const isLive = (record: ShareRecord, now: string): boolean => record.revokedAt === null && Date.parse(record.expiresAt) > Date.parse(now);

export class MemoryShareStore implements ShareStore {
  private readonly records = new Map<string, ShareRecord>();

  async create(record: ShareRecord): Promise<void> {
    for (const other of this.records.values()) {
      if (other.accountId === record.accountId && other.tourId === record.tourId && other.revokedAt === null) other.revokedAt = record.createdAt;
    }
    this.records.set(record.tokenHash, structuredClone(record));
  }

  async byToken(tokenHash: string): Promise<ShareRecord | undefined> {
    const found = this.records.get(tokenHash);
    return found && structuredClone(found);
  }

  async active(accountId: string, tourId: string, now: string): Promise<ShareRecord | undefined> {
    const found = [...this.records.values()]
      .filter((record) => record.accountId === accountId && record.tourId === tourId && isLive(record, now))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return found && structuredClone(found);
  }

  async update(tokenHash: string, changes: Changes): Promise<void> {
    const found = this.records.get(tokenHash);
    if (found) Object.assign(found, structuredClone(changes));
  }
}

type Row = { token_hash: string; account_id: string; tour_id: string; document: Pick<ShareRecord, 'plan' | 'checkedInAt' | 'revokedAt' | 'messages'>; created_at: Date; expires_at: Date };
const fromRow = (row: Row): ShareRecord => ({
  tokenHash: row.token_hash,
  accountId: row.account_id,
  tourId: row.tour_id,
  createdAt: row.created_at.toISOString(),
  expiresAt: row.expires_at.toISOString(),
  ...row.document,
});

/** `wander_tour_shares`; rows go with the tour (cascade). */
export class PostgresShareStore implements ShareStore {
  private readonly pool: Database;
  constructor(pool: Database) {
    this.pool = pool;
  }

  async create(record: ShareRecord): Promise<void> {
    const { tokenHash, accountId, tourId, createdAt, expiresAt, ...document } = record;
    await this.pool.query(
      `UPDATE wander_tour_shares SET document = jsonb_set(document, '{revokedAt}', to_jsonb($3::text))
       WHERE account_id = $1 AND tour_id = $2 AND document->>'revokedAt' IS NULL`,
      [accountId, tourId, createdAt],
    );
    await this.pool.query(
      'INSERT INTO wander_tour_shares (token_hash, account_id, tour_id, document, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [tokenHash, accountId, tourId, document, createdAt, expiresAt],
    );
  }

  async byToken(tokenHash: string): Promise<ShareRecord | undefined> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM wander_tour_shares WHERE token_hash = $1', [tokenHash]);
    return rows[0] && fromRow(rows[0]);
  }

  async active(accountId: string, tourId: string, now: string): Promise<ShareRecord | undefined> {
    const { rows } = await this.pool.query<Row>(
      `SELECT * FROM wander_tour_shares WHERE account_id = $1 AND tour_id = $2 AND document->>'revokedAt' IS NULL AND expires_at > $3
       ORDER BY created_at DESC LIMIT 1`,
      [accountId, tourId, now],
    );
    return rows[0] && fromRow(rows[0]);
  }

  async update(tokenHash: string, changes: Changes): Promise<void> {
    await this.pool.query('UPDATE wander_tour_shares SET document = document || $2::jsonb WHERE token_hash = $1', [tokenHash, changes]);
  }
}
