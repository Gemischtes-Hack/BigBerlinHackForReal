import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_TOUR_SETTINGS, type Tour, type TourSettings, type TourSettingsPatch } from '@wander/contracts';
import type { AccountTourSummary, TripMeta } from '@wander/planning';
import type { GearResult, MealsResult, TourSupplyResults } from '@wander/supplies';
import type { BriefingLang, TourBriefing } from '@wander/briefing';
import type { PlanResult } from '../planning/plan.ts';
import { transaction, type Database } from './postgres.ts';

export const isRouteId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
type Kind = keyof TourSupplyResults;
type SupplyResult = GearResult | MealsResult;

export interface ImportedRoute {
  tour: Tour;
  trip: TripMeta;
}

type StoredPlan = PlanResult | { imported: ImportedRoute } | { deleted: true };
const importId = (owner: string, tourId: string) => {
  const key = createHash('sha256').update(`wander-legacy:${owner}:${tourId}`).digest('hex');
  return `${key.slice(0, 8)}-${key.slice(8, 12)}-${key.slice(12, 16)}-${key.slice(16, 20)}-${key.slice(20, 32)}`;
};

export interface AccountTour extends AccountTourSummary {
  itineraryId: string;
  plan: StoredPlan;
  /** Start shift and stage chosen for this tour; the defaults while unchanged. */
  settings: TourSettings;
}

const mergeSettings = (current: TourSettings | null | undefined, patch: TourSettingsPatch, at: string): TourSettings => ({
  ...DEFAULT_TOUR_SETTINGS, ...current,
  ...(patch.departureShiftMin !== undefined ? { departureShiftMin: patch.departureShiftMin } : {}),
  ...(patch.stage !== undefined ? { stage: patch.stage } : {}),
  updatedAt: at,
});

export interface TourStore {
  recordPlan(owner: string, id: string, plan: PlanResult): Promise<PlanResult>;
  importRoute(owner: string, snapshot: ImportedRoute): Promise<string>;
  list(owner: string, offset: number, savedOnly?: boolean): Promise<AccountTourSummary[]>;
  get(owner: string, id: string): Promise<AccountTour | undefined>;
  save(owner: string, id: string): Promise<boolean>;
  /** Changes some settings of an account tour; undefined when the account has no such tour. */
  updateSettings(owner: string, id: string, patch: TourSettingsPatch): Promise<TourSettings | undefined>;
  remove(owner: string, id: string): Promise<boolean>;
  supplies(owner: string, id: string): Promise<TourSupplyResults>;
  beginSupply(owner: string, id: string): Promise<string | undefined>;
  putSupply(owner: string, id: string, kind: Kind, generation: string, result: SupplyResult): Promise<SupplyResult>;
  /** Latest briefing per language; removed with the tour. */
  briefings(owner: string, id: string): Promise<TourBriefings>;
  putBriefing(owner: string, id: string, briefing: TourBriefing): Promise<boolean>;
}

export type TourBriefings = Partial<Record<BriefingLang, TourBriefing>>;

export const TOUR_PAGE_SIZE = 50;

function preparePlan(plan: PlanResult) {
  const routeIds = Object.fromEntries(plan.itineraries.filter((candidate) => candidate.failedDays.length === 0)
    .map((candidate) => [candidate.id, randomUUID()]));
  const { profile: _profile, ...snapshot } = plan;
  return { ...snapshot, routeIds };
}

function removeItinerary(plan: PlanResult, id: string): PlanResult {
  const routeIds = { ...plan.routeIds };
  delete routeIds[id];
  return {
    ...plan, routeIds,
    itineraries: plan.itineraries.filter((itinerary) => itinerary.id !== id),
    alternatives: plan.alternatives.filter((alternative) => alternative.id !== id),
  };
}

const summaryColumns = `t.id::text, t.title, t.created_at AS "createdAt", t.saved_at AS "savedAt", t.settings->>'updatedAt' AS "settingsUpdatedAt"`;

export class PostgresTourStore implements TourStore {
  private readonly pool: Database;
  constructor(pool: Database) {
    this.pool = pool;
  }

  recordPlan(owner: string, id: string, plan: PlanResult): Promise<PlanResult> {
    return transaction(this.pool, async (client) => {
      const snapshot = preparePlan(plan);
      const result = await client.query(
        'INSERT INTO wander_plans (account_id, id, document) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [owner, id, snapshot],
      );
      if (result.rowCount === 0) {
        const existing = await client.query<{ document: StoredPlan }>('SELECT document FROM wander_plans WHERE account_id = $1 AND id = $2', [owner, id]);
        const previous = existing.rows[0]!.document;
        if ('deleted' in previous || 'imported' in previous) throw new Error('Dieser Tourenplan ist nicht mehr verfügbar.');
        return previous;
      }
      for (const it of plan.itineraries) {
        const routeId = snapshot.routeIds[it.id];
        if (!routeId) continue;
        await client.query('INSERT INTO wander_tours (account_id, plan_id, id, itinerary_id, title) VALUES ($1, $2, $3, $4, $5)', [owner, id, routeId, it.id, it.title]);
      }
      return snapshot;
    });
  }

  importRoute(owner: string, snapshot: ImportedRoute): Promise<string> {
    const id = importId(owner, snapshot.tour.id);
    return transaction(this.pool, async (client) => {
      const route = { ...snapshot, tour: { ...snapshot.tour, id } };
      await client.query(
        `INSERT INTO wander_plans (account_id, id, document) VALUES ($1, $2, $3) ON CONFLICT (account_id, id)
         DO UPDATE SET document = EXCLUDED.document WHERE wander_plans.document ? 'deleted'`,
        [owner, id, { imported: route }],
      );
      await client.query(
        'INSERT INTO wander_tours (account_id, plan_id, id, itinerary_id, title, saved_at) VALUES ($1, $2, $2, $3, $4, now()) ON CONFLICT DO NOTHING',
        [owner, id, 'import', route.tour.title],
      );
      return id;
    });
  }

  async list(owner: string, offset: number, savedOnly = false): Promise<AccountTourSummary[]> {
    return (await this.pool.query<AccountTourSummary>(
      `SELECT ${summaryColumns} FROM wander_tours t WHERE account_id = $1 AND (NOT $4::boolean OR t.saved_at IS NOT NULL) ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`,
      [owner, TOUR_PAGE_SIZE + 1, offset, savedOnly],
    )).rows;
  }

  async get(owner: string, id: string): Promise<AccountTour | undefined> {
    const row = (await this.pool.query<Omit<AccountTour, 'settings'> & { settings: TourSettings | null }>(
      `SELECT ${summaryColumns}, t.itinerary_id AS "itineraryId", p.document AS plan, t.settings FROM wander_tours t
       JOIN wander_plans p ON (t.account_id, t.plan_id) = (p.account_id, p.id) WHERE t.account_id = $1 AND t.id = $2`,
      [owner, id],
    )).rows[0];
    return row && { ...row, settings: { ...DEFAULT_TOUR_SETTINGS, ...row.settings } };
  }

  updateSettings(owner: string, id: string, patch: TourSettingsPatch): Promise<TourSettings | undefined> {
    return transaction(this.pool, async (client) => {
      const { rows } = await client.query<{ settings: TourSettings | null }>(
        'SELECT settings FROM wander_tours WHERE account_id = $1 AND id = $2 FOR UPDATE', [owner, id],
      );
      if (!rows[0]) return undefined;
      const next = mergeSettings(rows[0].settings, patch, new Date().toISOString());
      await client.query('UPDATE wander_tours SET settings = $3 WHERE account_id = $1 AND id = $2', [owner, id, next]);
      return next;
    });
  }

  async save(owner: string, id: string): Promise<boolean> {
    return Boolean((await this.pool.query('UPDATE wander_tours SET saved_at = COALESCE(saved_at, now()) WHERE account_id = $1 AND id = $2', [owner, id])).rowCount);
  }

  async remove(owner: string, id: string): Promise<boolean> {
    return transaction(this.pool, async (client) => {
      const locked = await client.query<{ plan_id: string }>(
        `SELECT p.id AS plan_id FROM wander_plans p JOIN wander_tours t ON (p.account_id, p.id) = (t.account_id, t.plan_id)
         WHERE t.account_id = $1 AND t.id = $2 FOR UPDATE OF p`, [owner, id],
      );
      if (locked.rows.length === 0) return false;
      const row = await client.query<{ plan_id: string; itinerary_id: string }>('DELETE FROM wander_tours WHERE account_id = $1 AND id = $2 RETURNING plan_id, itinerary_id', [owner, id]);
      const planId = row.rows[0]?.plan_id;
      if (!planId) return false;
      const { rows } = await client.query<{ document: StoredPlan }>(
        'SELECT document FROM wander_plans WHERE account_id = $1 AND id = $2 FOR UPDATE', [owner, planId],
      );
      const document = rows[0]!.document;
      const remaining = 'itineraries' in document ? removeItinerary(document, row.rows[0]!.itinerary_id) : undefined;
      const replacement = remaining?.itineraries.length ? remaining : { deleted: true };
      await client.query('UPDATE wander_plans SET document = $3 WHERE account_id = $1 AND id = $2', [owner, planId, replacement]);
      return true;
    });
  }

  async supplies(owner: string, id: string): Promise<TourSupplyResults> {
    const { rows } = await this.pool.query<{ kind: Kind; generatedAt: Date; result: SupplyResult }>(
      'SELECT kind, generated_at AS "generatedAt", result FROM wander_tour_supplies WHERE account_id = $1 AND tour_id = $2', [owner, id],
    );
    return Object.fromEntries(rows.map(({ kind, generatedAt, result }) => [kind, { generatedAt: generatedAt.toISOString(), result }]));
  }

  async beginSupply(owner: string, id: string): Promise<string | undefined> {
    return (await this.pool.query<{ generation: string }>(
      "SELECT nextval('wander_generation')::text AS generation FROM wander_tours WHERE account_id = $1 AND id = $2", [owner, id],
    )).rows[0]?.generation;
  }

  async putSupply(owner: string, id: string, kind: Kind, generation: string, result: SupplyResult): Promise<SupplyResult> {
    const { rows } = await this.pool.query<{ result: SupplyResult }>(
      `INSERT INTO wander_tour_supplies (account_id, tour_id, kind, generation, result) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (account_id, tour_id, kind) DO UPDATE SET result = EXCLUDED.result, generation = EXCLUDED.generation, generated_at = now()
       WHERE wander_tour_supplies.generation < EXCLUDED.generation RETURNING result`,
      [owner, id, kind, generation, result],
    );
    return rows[0]?.result ?? (await this.supplies(owner, id))[kind]?.result ?? result;
  }

  async briefings(owner: string, id: string): Promise<TourBriefings> {
    const { rows } = await this.pool.query<{ lang: BriefingLang; document: TourBriefing }>(
      'SELECT lang, document FROM wander_tour_briefings WHERE account_id = $1 AND tour_id = $2', [owner, id],
    );
    return Object.fromEntries(rows.map(({ lang, document }) => [lang, document]));
  }

  async putBriefing(owner: string, id: string, briefing: TourBriefing): Promise<boolean> {
    // Only for an existing tour of this account; the foreign key would reject it anyway.
    const result = await this.pool.query(
      `INSERT INTO wander_tour_briefings (account_id, tour_id, lang, document)
       SELECT account_id, id, $3, $4 FROM wander_tours WHERE account_id = $1 AND id = $2
       ON CONFLICT (account_id, tour_id, lang) DO UPDATE SET document = EXCLUDED.document, generated_at = now()`,
      [owner, id, briefing.lang, briefing],
    );
    return Boolean(result.rowCount);
  }
}

interface DevTour extends Omit<AccountTour, 'settings'> {
  settings?: TourSettings;
  owner: string;
  planId: string;
  results: TourSupplyResults;
  generation: Partial<Record<Kind, number>>;
  briefings?: TourBriefings;
}

/** Local single-process mode for the credential-free development workflow. */
export class LocalTourStore implements TourStore {
  private rows: DevTour[] = [];
  private counter = 0;
  private readonly path: string | undefined;
  constructor(path?: string) {
    this.path = path;
    if (!path) return;
    try {
      this.rows = JSON.parse(readFileSync(path, 'utf8')) as DevTour[];
      this.counter = this.rows.reduce((max, row) => Math.max(max, ...Object.values(row.generation)), 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private flush(rows: DevTour[]) {
    if (this.path) {
      mkdirSync(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.tmp`;
      writeFileSync(tmp, JSON.stringify(rows), { mode: 0o600 });
      renameSync(tmp, this.path);
    }
    this.rows = rows;
  }

  async recordPlan(owner: string, planId: string, plan: PlanResult): Promise<PlanResult> {
    const existing = this.rows.find((row) => row.owner === owner && row.planId === planId);
    if (existing && 'itineraries' in existing.plan) return existing.plan;
    const snapshot = preparePlan(plan);
    const rows = plan.itineraries.flatMap((candidate): DevTour[] => {
      const id = snapshot.routeIds[candidate.id];
      return id ? [{ owner, planId, id, itineraryId: candidate.id, title: candidate.title, createdAt: new Date().toISOString(), savedAt: null, plan: snapshot, results: {}, generation: {} }] : [];
    });
    this.flush([...rows, ...this.rows]);
    return snapshot;
  }

  async importRoute(owner: string, snapshot: ImportedRoute): Promise<string> {
    const id = importId(owner, snapshot.tour.id);
    if (!this.rows.some((row) => row.owner === owner && row.id === id)) {
      const now = new Date().toISOString();
      const plan = { imported: { ...snapshot, tour: { ...snapshot.tour, id } } };
      this.flush([{ owner, id, planId: id, plan, itineraryId: 'import', title: snapshot.tour.title, createdAt: now, savedAt: now, generation: {}, results: {} }, ...this.rows]);
    }
    return id;
  }

  async list(owner: string, offset: number, savedOnly = false): Promise<AccountTourSummary[]> {
    return this.rows.filter((row) => row.owner === owner && (!savedOnly || row.savedAt !== null)).slice(offset, offset + TOUR_PAGE_SIZE + 1)
      .map(({ id, title, createdAt, savedAt, settings }) => ({ id, title, createdAt, savedAt, settingsUpdatedAt: settings?.updatedAt ?? null }));
  }

  async get(owner: string, id: string): Promise<(DevTour & AccountTour) | undefined> {
    const row = this.rows.find((candidate) => candidate.owner === owner && candidate.id === id);
    return row && { ...row, settings: { ...DEFAULT_TOUR_SETTINGS, ...row.settings } };
  }

  async updateSettings(owner: string, id: string, patch: TourSettingsPatch): Promise<TourSettings | undefined> {
    const row = this.rows.find((candidate) => candidate.owner === owner && candidate.id === id);
    if (!row) return undefined;
    const settings = mergeSettings(row.settings, patch, new Date().toISOString());
    this.flush(this.rows.map((candidate) => candidate === row ? { ...row, settings } : candidate));
    return settings;
  }

  async save(owner: string, id: string): Promise<boolean> {
    if (!this.rows.some((row) => row.owner === owner && row.id === id)) return false;
    this.flush(this.rows.map((row) => row.owner === owner && row.id === id ? { ...row, savedAt: row.savedAt ?? new Date().toISOString() } : row));
    return true;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    const removed = this.rows.find((row) => row.owner === owner && row.id === id);
    if (!removed) return false;
    const next = this.rows.filter((row) => row !== removed).map((row) =>
      row.owner === owner && row.planId === removed.planId && 'itineraries' in row.plan ? { ...row, plan: removeItinerary(row.plan, removed.itineraryId) } : row,
    );
    this.flush(next);
    return true;
  }

  async supplies(owner: string, id: string): Promise<TourSupplyResults> {
    return (await this.get(owner, id))?.results ?? {};
  }

  async beginSupply(owner: string, id: string): Promise<string | undefined> {
    return (await this.get(owner, id)) ? String(++this.counter) : undefined;
  }

  async putSupply(owner: string, id: string, kind: Kind, generation: string, result: SupplyResult): Promise<SupplyResult> {
    const row = this.rows.find((candidate) => candidate.owner === owner && candidate.id === id);
    if (!row) throw new Error('Tour nicht gefunden');
    const token = Number(generation);
    if ((row.generation[kind] ?? 0) >= token) return row.results[kind]?.result ?? result;
    const updated = { ...row, results: { ...row.results, [kind]: { result, generatedAt: new Date().toISOString() } }, generation: { ...row.generation, [kind]: token } };
    this.flush(this.rows.map((candidate) => candidate === row ? updated : candidate));
    return result;
  }

  async briefings(owner: string, id: string): Promise<TourBriefings> {
    return (await this.get(owner, id))?.briefings ?? {};
  }

  async putBriefing(owner: string, id: string, briefing: TourBriefing): Promise<boolean> {
    const row = this.rows.find((candidate) => candidate.owner === owner && candidate.id === id);
    if (!row) return false;
    const updated = { ...row, briefings: { ...row.briefings, [briefing.lang]: briefing } };
    this.flush(this.rows.map((candidate) => candidate === row ? updated : candidate));
    return true;
  }
}
