import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Intent, RevisionAction } from '@wander/planning';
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
    const result = await run(controller.signal, (step, detail) => write({ type: 'progress', step, detail }));
    write({ type: 'result', plan: result });
  } catch (error) {
    write({ type: 'error', message: controller.signal.aborted ? 'abgebrochen' : (error as Error).message });
  }
  reply.raw.end();
}

export function registerPlanningRoutes(app: FastifyInstance, deps: PlanningDeps): void {
  app.get('/planning/config', async () => ({
    gemini: Boolean(deps.config.geminiKey),
    tavily: Boolean(deps.config.tavilyKey),
    model: deps.config.geminiModel,
    router: 'brouter hiking-mountain',
  }));

  app.post<{ Body: { sentence: string } }>(
    '/planning/plan',
    { schema: { body: { type: 'object', required: ['sentence'], properties: { sentence: { type: 'string', minLength: 3, maxLength: 500 } } } } },
    (request, reply) => stream(request, reply, (abort, progress) => plan(deps, request.body.sentence, abort, progress)),
  );

  app.post<{ Body: { intent: Intent; revision: number } }>(
    '/planning/replan',
    { schema: { body: { type: 'object', required: ['intent', 'revision'] } } },
    (request, reply) => stream(request, reply, (abort, progress) => replan(deps, request.body.intent, request.body.revision, abort, progress)),
  );

  app.post<{ Body: { plan: PlanResult; action: RevisionAction } }>(
    '/planning/revise',
    {
      schema: {
        body: { type: 'object', required: ['plan', 'action'], properties: { action: { type: 'string', enum: ['shorter', 'reverse', 'meal'] } } },
      },
    },
    (request, reply) => stream(request, reply, (abort, progress) => revise(deps, request.body.plan, request.body.action, abort, progress)),
  );

  // Turns one measured alternative into a contract tour for map, forecast and offline pack.
  app.post<{ Body: { plan: PlanResult; alternativeId: string } }>(
    '/planning/tour',
    { bodyLimit: 4 * 1024 * 1024, schema: { body: { type: 'object', required: ['plan', 'alternativeId'], properties: { alternativeId: { type: 'string' } } } } },
    async (request, reply) => {
      try {
        return { tour: await plannedTour(deps, request.body.plan, request.body.alternativeId, AbortSignal.timeout(deps.config.timeoutMs)) };
      } catch (error) {
        return reply.code(422).send({ error: (error as Error).message });
      }
    },
  );
}
