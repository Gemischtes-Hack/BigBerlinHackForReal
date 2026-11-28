import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { completeIntent, MAX_DAYS, MAX_GROUP, tripMeta, type HikerProfile, type Intent, type RevisionAction, type TripOverrides } from '@wander/planning';
import { parseTour, type Position, type Tour } from '@wander/contracts';
import { annotateLine, enrichTour } from './enrich.ts';
import { plan, plannedTour, replan, revise, type PlanResult, type PlanningDeps, type Progress } from './plan.ts';

/**
 * Streams NDJSON: {type:"progress"} lines, then one {type:"result"} or {type:"error"}.
 * Closing the connection cancels provider calls.
 */
async function stream(request: FastifyRequest, reply: FastifyReply, run: (abort: AbortSignal, progress: Progress) => Promise<PlanResult>) {
  const controller = new AbortController();
  reply.raw.on('close', () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const write = (line: unknown) => reply.raw.write(`${JSON.stringify(line)}\n`);
  try {
    const result = await run(controller.signal, (step, detail) => write({ type: 'progress', step, ...(detail === undefined ? {} : { detail }) }));
    write({ type: 'result', plan: result });
  } catch (error) {
    write({ type: 'error', message: controller.signal.aborted ? 'abgebrochen' : (error as Error).message });
  }
  reply.raw.end();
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

export function registerPlanningRoutes(app: FastifyInstance, deps: PlanningDeps): void {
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
      stream(request, reply, (abort, progress) =>
        plan(deps, { sentence: request.body.sentence, ...(request.body.trip ? { trip: request.body.trip } : {}), ...(request.body.profile ? { profile: request.body.profile } : {}) }, abort, progress),
      ),
  );

  app.post<{ Body: { intent: Intent; revision: number; sentence?: string; profile?: HikerProfile } }>(
    '/planning/replan',
    { schema: { body: { type: 'object', required: ['intent', 'revision'], properties: { sentence: { type: 'string', maxLength: 500 }, profile: profileSchema } } } },
    (request, reply) =>
      stream(request, reply, (abort, progress) =>
        replan(deps, request.body.intent, request.body.revision, abort, progress, { sentence: request.body.sentence, profile: request.body.profile }),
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
    (request, reply) => stream(request, reply, (abort, progress) => revise(deps, request.body.plan, request.body.action, abort, progress)),
  );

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
        const tour = await plannedTour(deps, request.body.plan, id, AbortSignal.timeout(deps.config.timeoutMs));
        const trip = tripMeta(completeIntent(request.body.plan.intent ?? {}, new Date(deps.now()).toISOString().slice(0, 10)));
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
