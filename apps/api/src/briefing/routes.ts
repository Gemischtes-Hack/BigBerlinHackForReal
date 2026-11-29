import type { FastifyInstance } from 'fastify';
import { parseTour, toInstant } from '@wander/contracts';
import {
  REPHRASE_SCHEMA,
  assembleBriefing,
  prepareBriefing,
  rephrasePrompt,
  templateSentences,
  validateSentences,
  type BriefingLang,
  type BriefingSentence,
  type BulletinSummary,
  type TourBriefing,
} from '@wander/briefing';
import type { Fetch, PlanningConfig } from '../planning/providers.ts';
import { geminiJson, type Schema } from '../supplies/providers.ts';
import { isRouteId, type TourStore } from '../persistence/tours.ts';

export interface BriefingDeps {
  config: PlanningConfig;
  fetch: Fetch;
  now: () => number;
  tours?: TourStore | undefined;
  /** Prepares speech for the first sentence, so „Vorlesen“ starts at once. */
  warmSpeech?: ((text: string, lang: BriefingLang) => void) | undefined;
}

const STATUSES = new Set(['ok', 'unavailable', 'unsupported_region', 'not_checked']);
const instant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

/** Keeps only a well-formed regional summary; anything else is ignored rather than trusted. */
function readBulletin(input: unknown): BulletinSummary | undefined {
  if (typeof input !== 'object' || input === null) return undefined;
  const value = input as Record<string, unknown>;
  if (typeof value['providerName'] !== 'string' || !STATUSES.has(String(value['status'])) || !instant(value['checkedAt']) || !Array.isArray(value['stages'])) return undefined;
  const stages = (value['stages'] as unknown[]).flatMap((entry) => {
    const stage = entry as Record<string, unknown>;
    const level = Number(stage?.['maxLevel']);
    return typeof stage?.['id'] === 'string' && Number.isInteger(level) && level >= 1 && level <= 5 && instant(stage['validFrom']) && instant(stage['validUntil'])
      ? [{ id: stage['id'], maxLevel: level, validFrom: stage['validFrom'], validUntil: stage['validUntil'] }]
      : [];
  });
  return {
    providerName: value['providerName'].slice(0, 120),
    ...(typeof value['sourceUrl'] === 'string' && /^https:\/\//.test(value['sourceUrl']) ? { sourceUrl: value['sourceUrl'] } : {}),
    status: value['status'] as BulletinSummary['status'],
    checkedAt: value['checkedAt'],
    stages,
  };
}

export function registerBriefingRoutes(app: FastifyInstance, deps: BriefingDeps): void {
  // Facts come from the posted tour; Gemini may only rephrase them, otherwise the template answers.
  app.post<{ Body: { tour?: unknown; lang?: string; routeId?: string; bulletin?: unknown } }>(
    '/briefing',
    { bodyLimit: 8 * 1024 * 1024, schema: { body: { type: 'object', required: ['tour'] } } },
    async (request, reply) => {
      const parsed = parseTour(request.body.tour);
      if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'Tour nicht lesbar' });
      const tour = parsed.tour;
      const lang: BriefingLang = request.body.lang === 'en' ? 'en' : 'de';
      const now = toInstant(deps.now());
      const prepared = prepareBriefing(tour, { lang, now, bulletin: readBulletin(request.body.bulletin) });
      // A client that reads NDJSON gets the template at once and the rephrased text when Gemini answers.
      const streaming = String(request.headers.accept ?? '').includes('application/x-ndjson');
      if (streaming) {
        reply.hijack();
        reply.raw.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
        const draft = assembleBriefing(tour, prepared, { generatedAt: now, sentences: templateSentences(prepared.facts), method: 'template', model: null, fallbackReason: deps.config.geminiKey ? 'Entwurf, Gemini formuliert noch' : 'Gemini nicht konfiguriert' });
        reply.raw.write(`${JSON.stringify({ type: 'draft', briefing: draft })}\n`);
      }

      let sentences: BriefingSentence[] = templateSentences(prepared.facts);
      let method: TourBriefing['method'] = 'template';
      let fallbackReason: string | null = 'Gemini nicht konfiguriert';
      if (deps.config.geminiKey) {
        try {
          const { system, prompt } = rephrasePrompt(prepared);
          const { data } = await geminiJson(deps.config, deps.fetch, { system, prompt, schema: REPHRASE_SCHEMA as unknown as Schema, timeoutMs: deps.config.timeoutMs, temperature: 0.2, thinking: 'low' }, AbortSignal.timeout(deps.config.timeoutMs));
          const checked = validateSentences(data, prepared.facts, lang);
          if (checked.ok) {
            sentences = checked.sentences;
            method = 'gemini';
            fallbackReason = null;
          } else fallbackReason = `Umformulierung verworfen: ${checked.reason}`;
        } catch (error) {
          fallbackReason = `Gemini nicht verfügbar: ${(error as Error).message}`.slice(0, 200);
        }
      }
      const briefing = assembleBriefing(tour, prepared, {
        generatedAt: now, sentences, method, model: method === 'gemini' ? deps.config.geminiModel : null, fallbackReason,
      });

      deps.warmSpeech?.(briefing.sentences[0]?.text ?? '', lang);

      const routeId = request.body.routeId;
      let stored = false;
      if (deps.tours && request.account && isRouteId(routeId) && routeId === tour.id) {
        stored = await deps.tours.putBriefing(request.account.id, routeId, briefing).catch(() => false);
      }
      if (!streaming) return reply.header('cache-control', 'no-store').send({ briefing, stored });
      reply.raw.end(`${JSON.stringify({ type: 'result', briefing, stored })}\n`);
      return reply;
    },
  );

  const tours = deps.tours;
  if (!tours) return;
  app.get<{ Params: { id: string } }>('/tours/:id/briefing', async (request, reply) => {
    if (!request.account) return reply.code(401).send({ error: 'unauthenticated' });
    const id = request.params.id;
    if (!isRouteId(id) || !await tours.get(request.account.id, id)) return reply.code(404).send({ error: 'Tour nicht gefunden' });
    return reply.header('cache-control', 'no-store').send({ briefings: await tours.briefings(request.account.id, id) });
  });
}
