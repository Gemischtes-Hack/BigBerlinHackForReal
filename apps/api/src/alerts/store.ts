import type { Database } from '../persistence/postgres.ts';

export type AlertStatus = 'scheduled' | 'sending' | 'sent' | 'dry-run' | 'cancelled' | 'failed';

/** One late-return alert: "if I am not back by `dueAt`, text this number". */
export interface ReturnAlert {
  id: string;
  accountId: string;
  tourId: string;
  tourTitle: string;
  dueAt: string;
  timeZone: string;
  /** Digits with country code; only kept until the alert fired or was cancelled. */
  phone: string | null;
  /** Masked number, kept for the UI after the number is deleted. */
  contact: string;
  name: string | null;
  senderName: string;
  status: AlertStatus;
  createdAt: string;
  firedAt: string | null;
  cancelledAt: string | null;
  error?: string;
}

type Changes = Partial<Pick<ReturnAlert, 'status' | 'phone' | 'firedAt' | 'cancelledAt' | 'error'>>;

export interface AlertStore {
  create(alert: ReturnAlert): Promise<void>;
  /** The newest alert of a tour, any status. */
  latest(accountId: string, tourId: string): Promise<ReturnAlert | undefined>;
  /** Scheduled alerts of an account. */
  scheduled(accountId: string): Promise<ReturnAlert[]>;
  /** Atomically moves due, scheduled alerts to `sending` and returns them (only one instance gets each). */
  claimDue(now: string): Promise<ReturnAlert[]>;
  update(id: string, changes: Changes): Promise<void>;
  /** Deletes the number of alerts that fired before `before`; returns how many. */
  purgeNumbers(before: string): Promise<number>;
}

export class MemoryAlertStore implements AlertStore {
  private readonly alerts = new Map<string, ReturnAlert>();

  async create(alert: ReturnAlert): Promise<void> {
    this.alerts.set(alert.id, structuredClone(alert));
  }

  async latest(accountId: string, tourId: string): Promise<ReturnAlert | undefined> {
    const found = [...this.alerts.values()]
      .filter((alert) => alert.accountId === accountId && alert.tourId === tourId)
      .at(-1); // insertion order: the newest last
    return found && structuredClone(found);
  }

  async scheduled(accountId: string): Promise<ReturnAlert[]> {
    return [...this.alerts.values()].filter((alert) => alert.accountId === accountId && alert.status === 'scheduled').map((alert) => structuredClone(alert));
  }

  async claimDue(now: string): Promise<ReturnAlert[]> {
    const due = [...this.alerts.values()].filter((alert) => alert.status === 'scheduled' && Date.parse(alert.dueAt) <= Date.parse(now));
    for (const alert of due) alert.status = 'sending';
    return due.map((alert) => structuredClone(alert));
  }

  async update(id: string, changes: Changes): Promise<void> {
    const found = this.alerts.get(id);
    if (found) Object.assign(found, structuredClone(changes));
  }

  async purgeNumbers(before: string): Promise<number> {
    let count = 0;
    for (const alert of this.alerts.values()) {
      if (alert.phone && alert.firedAt && Date.parse(alert.firedAt) < Date.parse(before)) {
        alert.phone = null;
        count += 1;
      }
    }
    return count;
  }
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS wander_return_alerts (
    id text PRIMARY KEY,
    seq bigserial,
    account_id text NOT NULL,
    tour_id text NOT NULL,
    status text NOT NULL,
    due_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    document jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS wander_return_alerts_due ON wander_return_alerts (status, due_at);
  CREATE INDEX IF NOT EXISTS wander_return_alerts_tour ON wander_return_alerts (account_id, tour_id, seq DESC);
`;

type Row = { id: string; seq?: string; account_id: string; tour_id: string; status: AlertStatus; due_at: Date; created_at: Date; document: Omit<ReturnAlert, 'id' | 'accountId' | 'tourId' | 'status' | 'dueAt' | 'createdAt'> };
const fromRow = ({ seq: _seq, ...row }: Row): ReturnAlert => ({
  ...row.document,
  id: row.id,
  accountId: row.account_id,
  tourId: row.tour_id,
  status: row.status,
  dueAt: row.due_at.toISOString(),
  createdAt: row.created_at.toISOString(),
});

/** `wander_return_alerts`: a plain row per alert; the number is removed from the row once it fired or was cancelled. */
export class PostgresAlertStore implements AlertStore {
  private readonly pool: Database;
  private ready: Promise<unknown> | undefined;
  constructor(pool: Database) {
    this.pool = pool;
  }

  private init(): Promise<unknown> {
    // one statement per query: PGlite runs parameterless queries one at a time as well
    this.ready ??= SCHEMA.split(';').map((sql) => sql.trim()).filter(Boolean)
      .reduce<Promise<unknown>>((done, sql) => done.then(() => this.pool.query(sql)), Promise.resolve());
    return this.ready;
  }

  async create(alert: ReturnAlert): Promise<void> {
    await this.init();
    const { id, accountId, tourId, status, dueAt, createdAt, ...document } = alert;
    await this.pool.query(
      'INSERT INTO wander_return_alerts (id, account_id, tour_id, status, due_at, created_at, document) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, accountId, tourId, status, dueAt, createdAt, document],
    );
  }

  async latest(accountId: string, tourId: string): Promise<ReturnAlert | undefined> {
    await this.init();
    const { rows } = await this.pool.query<Row>('SELECT * FROM wander_return_alerts WHERE account_id = $1 AND tour_id = $2 ORDER BY seq DESC LIMIT 1', [accountId, tourId]);
    return rows[0] && fromRow(rows[0]);
  }

  async scheduled(accountId: string): Promise<ReturnAlert[]> {
    await this.init();
    const { rows } = await this.pool.query<Row>("SELECT * FROM wander_return_alerts WHERE account_id = $1 AND status = 'scheduled'", [accountId]);
    return rows.map(fromRow);
  }

  async claimDue(now: string): Promise<ReturnAlert[]> {
    await this.init();
    const { rows } = await this.pool.query<Row>(
      "UPDATE wander_return_alerts SET status = 'sending' WHERE status = 'scheduled' AND due_at <= $1 RETURNING *",
      [now],
    );
    return rows.map(fromRow);
  }

  async update(id: string, changes: Changes): Promise<void> {
    await this.init();
    const { status, ...document } = changes;
    if (status) await this.pool.query('UPDATE wander_return_alerts SET status = $2 WHERE id = $1', [id, status]);
    if (Object.keys(document).length > 0) await this.pool.query('UPDATE wander_return_alerts SET document = document || $2::jsonb WHERE id = $1', [id, document]);
  }

  async purgeNumbers(before: string): Promise<number> {
    await this.init();
    const { rowCount } = await this.pool.query(
      "UPDATE wander_return_alerts SET document = document || '{\"phone\": null}'::jsonb WHERE document->>'phone' IS NOT NULL AND document->>'firedAt' IS NOT NULL AND (document->>'firedAt')::timestamptz < $1",
      [before],
    );
    return rowCount ?? 0;
  }
}
