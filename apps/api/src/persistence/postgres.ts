import { Pool, type PoolClient } from 'pg';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { ProfileDocument } from '@wander/supplies';
import { normalizeEmail, type User, type UserStore } from '../auth/users.ts';
import type { ProfileStore } from '../supplies/store.ts';

interface Queryable {
  query<Row = Record<string, unknown>>(sql: string, parameters?: unknown[]): Promise<{ rows: Row[]; rowCount: number | null }>;
}

export interface Database extends Queryable {
  end(): Promise<void>;
  transact<T>(run: (client: Queryable) => Promise<T>): Promise<T>;
}

function pgQuery(client: Pool | PoolClient): Queryable {
  return { async query<Row>(sql: string, parameters?: unknown[]) {
    const result = await client.query(sql, parameters);
    return { rows: result.rows as Row[], rowCount: result.rowCount };
  } };
}

function embeddedQuery(client: PGlite | Transaction): Queryable {
  return { async query<Row>(sql: string, parameters?: unknown[]) {
    const result = await client.query<Row>(sql, parameters);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  } };
}

export function transaction<T>(database: Database, run: (client: Queryable) => Promise<T>): Promise<T> {
  return database.transact(run);
}

async function pgTransaction<T>(pool: Pool, run: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(pgQuery(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const SCHEMA = `
        CREATE TABLE IF NOT EXISTS wander_accounts (
          id text PRIMARY KEY,
          email text UNIQUE NOT NULL,
          document jsonb NOT NULL
        );
        CREATE TABLE IF NOT EXISTS wander_profiles (
          account_id text PRIMARY KEY REFERENCES wander_accounts ON DELETE CASCADE,
          document jsonb NOT NULL
        );
        CREATE TABLE IF NOT EXISTS wander_plans (
          account_id text NOT NULL REFERENCES wander_accounts ON DELETE CASCADE,
          id uuid NOT NULL,
          document jsonb NOT NULL,
          PRIMARY KEY (account_id, id)
        );
        CREATE TABLE IF NOT EXISTS wander_tours (
          account_id text NOT NULL,
          plan_id uuid NOT NULL,
          id uuid NOT NULL,
          itinerary_id text NOT NULL,
          title text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          saved_at timestamptz,
          PRIMARY KEY (account_id, id),
          FOREIGN KEY (account_id, plan_id) REFERENCES wander_plans ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS wander_tours_library ON wander_tours (account_id, created_at DESC, id);
        ALTER TABLE wander_tours ADD COLUMN IF NOT EXISTS settings jsonb;
        CREATE SEQUENCE IF NOT EXISTS wander_generation;
        CREATE TABLE IF NOT EXISTS wander_tour_supplies (
          account_id text NOT NULL,
          tour_id uuid NOT NULL,
          kind text NOT NULL CHECK (kind IN ('gear', 'meals')),
          generation bigint NOT NULL,
          generated_at timestamptz NOT NULL DEFAULT now(),
          result jsonb NOT NULL,
          PRIMARY KEY (account_id, tour_id, kind),
          FOREIGN KEY (account_id, tour_id) REFERENCES wander_tours ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS wander_tour_briefings (
          account_id text NOT NULL,
          tour_id uuid NOT NULL,
          lang text NOT NULL CHECK (lang IN ('de', 'en')),
          generated_at timestamptz NOT NULL DEFAULT now(),
          document jsonb NOT NULL,
          PRIMARY KEY (account_id, tour_id, lang),
          FOREIGN KEY (account_id, tour_id) REFERENCES wander_tours ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS wander_tour_shares (
          token_hash text PRIMARY KEY,
          account_id text NOT NULL,
          tour_id uuid NOT NULL,
          document jsonb NOT NULL,
          created_at timestamptz NOT NULL,
          expires_at timestamptz NOT NULL,
          FOREIGN KEY (account_id, tour_id) REFERENCES wander_tours ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS wander_tour_shares_tour ON wander_tour_shares (account_id, tour_id, created_at DESC);
`;

export async function connectPostgres(connectionString: string): Promise<Database> {
  const pool = new Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000 });
  pool.on('error', () => console.error('[postgres] Idle connection was lost.'));
  try {
    await pgTransaction(pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(17230541)');
      await client.query(SCHEMA);
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
  return { ...pgQuery(pool), end: () => pool.end(), transact: (run) => pgTransaction(pool, run) };
}

export async function connectEmbeddedPostgres(directory: string): Promise<Database> {
  const db = await PGlite.create(directory);
  try {
    await db.exec(SCHEMA);
  } catch (error) {
    await db.close();
    throw error;
  }
  return {
    ...embeddedQuery(db),
    end: () => db.close(),
    transact: (run) => db.transaction((client) => run(embeddedQuery(client))),
  };
}

export class PostgresUserStore implements UserStore {
  private readonly pool: Database;
  constructor(pool: Database) {
    this.pool = pool;
  }

  async byId(id: string): Promise<User | undefined> {
    return (await this.pool.query<{ document: User }>('SELECT document FROM wander_accounts WHERE id = $1', [id])).rows[0]?.document;
  }

  async byEmail(email: string): Promise<User | undefined> {
    return (await this.pool.query<{ document: User }>('SELECT document FROM wander_accounts WHERE email = $1', [normalizeEmail(email)])).rows[0]?.document;
  }

  async add(user: User): Promise<void> {
    const email = normalizeEmail(user.email);
    const row = await this.pool.query(
      'INSERT INTO wander_accounts (id, email, document) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING',
      [user.id, email, { ...user, email }],
    );
    if (!row.rowCount) throw new Error('email-taken');
  }
}

export class PostgresProfileStore implements ProfileStore {
  private readonly pool: Database;
  constructor(pool: Database) {
    this.pool = pool;
  }

  async get(accountId: string): Promise<ProfileDocument> {
    const row = await this.pool.query<{ document: ProfileDocument }>('SELECT document FROM wander_profiles WHERE account_id = $1', [accountId]);
    return row.rows[0]?.document ?? { profile: {}, gear: [] };
  }

  async put(accountId: string, document: ProfileDocument): Promise<void> {
    await this.pool.query(
      'INSERT INTO wander_profiles (account_id, document) VALUES ($1, $2) ON CONFLICT (account_id) DO UPDATE SET document = EXCLUDED.document',
      [accountId, document],
    );
  }

  async patch(accountId: string, update: Partial<ProfileDocument>): Promise<ProfileDocument> {
    const row = await this.pool.query<{ document: ProfileDocument }>(
      `INSERT INTO wander_profiles (account_id, document) VALUES ($1, '{"profile":{},"gear":[]}'::jsonb || $2::jsonb)
       ON CONFLICT (account_id) DO UPDATE SET document = wander_profiles.document || $2::jsonb RETURNING document`,
      [accountId, update],
    );
    return row.rows[0]!.document;
  }
}
