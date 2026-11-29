import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { completeIntent, MAX_DAYS, MAX_GROUP, tripMeta, type HikerProfile, type Intent, type RevisionAction, type TripOverrides } from '@wander/planning';
import { applyTourSettings, parseTour, TourSettingsPatchSchema, type Position, type Tour } from '@wander/contracts';
import { isRouteId, TOUR_PAGE_SIZE, type TourStore } from '../persistence/tours.ts';
import { annotateLine, enrichTour } from './enrich.ts';
import { plan, plannedTour, replan, revise, type PlanResult, type PlanningDeps, type Progress } from './plan.ts';
import { timedFetch } from './timings.ts';

/** Provider failures in words for the hiker; Node reports an unreachable host as "fetch failed". */
function planningError(error: unknown): string {
  const failure = error as Error;
  if (failure.name === 'TimeoutError') return 'Ein Kartendienst hat zu lange nicht geantwortet. Bitte versuche es gleich noch einmal.';
  if (failure instanceof TypeError && /fetch failed/i.test(failure.message)) return 'Die Karten- und Routendienste sind gerade nicht erreichbar. Bitte versuche es gleich noch einmal.';
  return failure.message;
}

/**
 * Streams NDJSON: {type:"progress"} lines, then one {type:"result"} or {type:"error"}.
 * Closing the connection cancels provider calls.
 */
async function stream(request: FastifyRequest, reply: FastifyReply, deps: PlanningDeps, run: (deps: PlanningDeps, abort: AbortSignal, progress: Progress) => Promise<PlanResult>, store?: TourStore) {
  const controller = new AbortController();
  const timing = timedFetch(deps.fetch);
  const started = performance.now();
  reply.raw.on('close', () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const write = (line: unknown) => reply.raw.write(`${JSON.stringify(line)}\n`);
  try {
    const result = await run({ ...deps, fetch: timing.fetch }, controller.signal, (step, detail) => write({ type: 'progress', step, ...(detail === undefined ? {} : { detail }) }));
    const requestedId = request.headers['x-wander-request-id'];
    const recorded = store && request.account
      ? await store.recordPlan(request.account.id, isRouteId(requestedId) ? requestedId : randomUUID(), result)
      : result;
    write({ type: 'result', plan: recorded });
  } catch (error) {
    write({ type: 'error', message: controller.signal.aborted ? 'abgebrochen' : planningError(error) });
  }
  reply.raw.end();
  console.log(`[planung] ${request.routeOptions.url ?? request.url} · ${timing.summary(performance.now() - started)}`);
}

const tripSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    days: { type: 'integer', minimum: 1, maximum: MAX_DAYS },
    groupSize: { type: 'integer', minimum: 1, maximum: MAX_GROUP },
    children: { type: 'boolean' },
    startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  },
} as const;

/** From the profile store, if the client has one; free text is passed to the planner as given. */
const profileSchema = {
  type: 'object',
  properties: {
    experience: { type: 'string', maxLength: 80 },
    fitness: { type: 'string', maxLength: 80 },
    surefooted: { type: 'boolean' },
  },
} as const;

export function registerPlanningRoutes(app: FastifyInstance, deps: PlanningDeps, store?: TourStore): void {
  app.get('/planning/config', async () => ({
    gemini: Boolean(deps.config.geminiKey),
    tavily: Boolean(deps.config.tavilyKey),
    model: deps.config.geminiModel,
    router: 'brouter hiking-mountain',
    planner: deps.config.geminiKey ? 'agent' : 'regeln',
  }));

  app.post<{ Body: { sentence: string; trip?: TripOverrides; profile?: HikerProfile } }>(
    '/planning/plan',
    {
      schema: {
        body: {
          type: 'object',
          required: ['sentence'],
          properties: { sentence: { type: 'string', minLength: 3, maxLength: 500 }, trip: tripSchema, profile: profileSchema },
        },
      },
    },
    (request, reply) =>
      stream(request, reply, deps, (timed, abort, progress) =>
        plan(timed, { sentence: request.body.sentence, ...(request.body.trip ? { trip: request.body.trip } : {}), ...(request.body.profile ? { profile: request.body.profile } : {}) }, abort, progress), store,
      ),
  );

  app.post<{ Body: { intent: Intent; revision: number; sentence?: string; profile?: HikerProfile } }>(
    '/planning/replan',
    { schema: { body: { type: 'object', required: ['intent', 'revision'], properties: { sentence: { type: 'string', maxLength: 500 }, profile: profileSchema } } } },
    (request, reply) =>
      stream(request, reply, deps, (timed, abort, progress) =>
        replan(timed, request.body.intent, request.body.revision, abort, progress, { sentence: request.body.sentence, profile: request.body.profile }), store,
      ),
  );

  app.post<{ Body: { plan: PlanResult; action: RevisionAction } }>(
    '/planning/revise',
    {
      bodyLimit: 4 * 1024 * 1024,
      schema: {
        body: { type: 'object', required: ['plan', 'action'], properties: { action: { type: 'string', enum: ['shorter', 'reverse', 'meal'] } } },
      },
    },
    (request, reply) => stream(request, reply, deps, (timed, abort, progress) => revise(timed, request.body.plan, request.body.action, abort, progress), store),
  );

  if (store) {
    app.post<{ Body: { tour?: unknown } }>('/tours/import', { bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      const parsed = parseTour(request.body?.tour);
      if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'Tour nicht lesbar' });
      const id = await store.importRoute(request.account.id, { tour: parsed.tour, trip: { days: parsed.tour.stages.length, groupSize: 1, children: false } });
      return reply.header('cache-control', 'no-store').send({ id });
    });

    app.get<{ Querystring: { offset?: number; saved?: boolean } }>('/tours', {
      schema: { querystring: { type: 'object', properties: { offset: { type: 'integer', minimum: 0, maximum: 1_000_000 }, saved: { type: 'boolean' } } } },
    }, async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      const offset = request.query.offset ?? 0;
      const rows = await store.list(request.account.id, offset, request.query.saved === true);
      return reply.header('cache-control', 'no-store').send({ tours: rows.slice(0, TOUR_PAGE_SIZE), next: rows.length > TOUR_PAGE_SIZE ? offset + TOUR_PAGE_SIZE : null });
    });

    app.get<{ Params: { id: string } }>('/tours/:id', async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      const id = request.params.id;
      const row = isRouteId(id) ? await store.get(request.account.id, id) : undefined;
      if (!row || 'deleted' in row.plan) return reply.code(404).send({ error: 'Tour nicht gefunden' });
      // The tour is served with the account's start shift applied, so every device and offline copy starts at the same time.
      const { settings } = row;
      if ('imported' in row.plan) {
        const { tour, trip } = row.plan.imported;
        return reply.header('cache-control', 'no-store').send({ tour: applyTourSettings(tour, settings), trip, savedAt: row.savedAt, settings });
      }
      try {
        const tour = applyTourSettings(await plannedTour(deps, row.plan, row.itineraryId, AbortSignal.timeout(deps.config.timeoutMs), row.id), settings);
        const variant = row.plan.itineraries.find(({ id: candidateId }) => candidateId === row.itineraryId);
        const trip = {
          ...tripMeta(row.plan.intent), days: tour.stages.length, region: row.plan.intent.region.value,
          overnights: variant?.days.map(({ overnight }) => overnight.type) ?? [],
        };
        return reply.header('cache-control', 'no-store').send({ tour, trip, savedAt: row.savedAt, settings });
      } catch {
        return reply.code(422).send({ error: 'Tour konnte nicht geöffnet werden' });
      }
    });

    app.put<{ Params: { id: string } }>('/tours/:id/saved', async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      if (!isRouteId(request.params.id) || !await store.save(request.account.id, request.params.id)) return reply.code(404).send({ error: 'Tour nicht gefunden' });
      return reply.code(204).send();
    });

    // Start shift (minutes from the planned start) and stage to walk; the other device reads them with the tour.
    app.patch<{ Params: { id: string }; Body: unknown }>('/tours/:id/settings', async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      const patch = TourSettingsPatchSchema.safeParse(request.body);
      if (!patch.success) return reply.code(400).send({ error: 'Ungültige Toureinstellungen' });
      const settings = isRouteId(request.params.id) ? await store.updateSettings(request.account.id, request.params.id, patch.data) : undefined;
      if (!settings) return reply.code(404).send({ error: 'Tour nicht gefunden' });
      return reply.header('cache-control', 'no-store').send({ settings });
    });

    app.delete<{ Params: { id: string } }>('/tours/:id', async (request, reply) => {
      if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
      if (!isRouteId(request.params.id) || !await store.remove(request.account.id, request.params.id)) return reply.code(404).send({ error: 'Tour nicht gefunden' });
      return reply.code(204).send();
    });
  }

  // Turns one measured itinerary (or a one-day alternative) into a contract tour for map, forecast and offline pack.
  // Group size and days travel next to the tour, never inside the contract document.
  app.post<{ Body: { plan: PlanResult; itineraryId?: string; alternativeId?: string } }>(
    '/planning/tour',
    {
      bodyLimit: 8 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['plan'],
          anyOf: [{ required: ['itineraryId'] }, { required: ['alternativeId'] }],
          properties: { itineraryId: { type: 'string' }, alternativeId: { type: 'string' } },
        },
      },
    },
    async (request, reply) => {
      const id = (request.body.itineraryId ?? request.body.alternativeId) as string;
      try {
        const routeId = request.body.plan.routeIds?.[id];
        const row = store && request.account && isRouteId(routeId) ? await store.get(request.account.id, routeId) : undefined;
        if (routeId && (!row || !('itineraries' in row.plan))) return reply.code(404).send({ error: 'Tour nicht gefunden' });
        const source = row && 'itineraries' in row.plan ? row.plan : request.body.plan;
        const tour = await plannedTour(deps, source, row?.itineraryId ?? id, AbortSignal.timeout(deps.config.timeoutMs), row?.id);
        const trip = tripMeta(completeIntent(source.intent ?? {}, new Date(deps.now()).toISOString().slice(0, 10)));
        return { tour, trip: { ...trip, days: tour.stages.length } };
      } catch (error) {
        return reply.code(422).send({ error: (error as Error).message });
      }
    },
  );

  // route-hazards-pois: terrain hazards and places for an existing tour.
  app.post<{ Body: { tour: unknown } }>(
    '/planning/enrich',
    { bodyLimit: 4 * 1024 * 1024, schema: { body: { type: 'object', required: ['tour'] } } },
    async (request, reply) => {
      const parsed = parseTour(request.body.tour);
      if (parsed.outcome === 'invalid' || parsed.outcome === 'incompatible') return reply.code(422).send({ error: 'Tour nicht lesbar', outcome: parsed.outcome });
      const tour: Tour = await enrichTour(parsed.tour, { fetch: deps.fetch, now: deps.now, timeoutMs: deps.config.timeoutMs });
      return { tour };
    },
  );

  // route-hazards-pois: the same for a raw planner line, so the planner map can mark a variant before a tour exists.
  app.post<{ Body: { coordinates: number[][] } }>(
    '/planning/annotate',
    {
      bodyLimit: 2 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['coordinates'],
          properties: { coordinates: { type: 'array', minItems: 2, maxItems: 20000, items: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'number' } } } },
        },
      },
    },
    async (request, reply) => {
      const coordinates = request.body.coordinates.map(([lon, lat]) => [lon, lat] as Position);
      if (coordinates.some(([lon, lat]) => !(Math.abs(lon!) <= 180 && Math.abs(lat!) <= 90))) return reply.code(422).send({ error: 'Koordinaten außerhalb des Wertebereichs' });
      const annotation = await annotateLine(coordinates, { fetch: deps.fetch, now: deps.now, timeoutMs: deps.config.timeoutMs });
      return { hazards: annotation.hazards, pois: annotation.pois, lengthM: annotation.lengthM, unchecked: annotation.unchecked };
    },
  );
}
