import { routeAlbina } from '../regional/warning.ts';
import { seasonalForTour } from '../providers/seasonal.ts';
import type { FastifyInstance } from 'fastify';
import { parseTour, type Tour } from '@wander/contracts';
import type { Pace } from '@wander/forecast';
import { addDays, buildTimeline, assessStart, findWindows, localClock, localDate, zonedToUtc } from '@wander/forecast';
import type { Fetch } from '../providers/open-meteo.ts';
import { metNorway } from '../providers/met-norway.ts';
import { googleWeather } from '../providers/google-weather.ts';
import { loadInputs } from './inputs.ts';
import type { ForecastInputs, SourceMode } from './inputs.ts';

export interface ForecastDeps {
  tour: Tour;
  fetch: Fetch;
  now: () => number;
  recordedDir: string;
  /** Google Maps Platform Weather API key. The model is left out without one. */
  googleWeatherKey?: () => string | undefined;
}

const sourceSchema = { type: 'string', enum: ['live', 'recorded', 'auto'], default: 'auto' } as const;
const paceSchema = { type: 'string', enum: ['normal', 'leisurely', 'child'], default: 'normal' } as const;

function sourceInfo(inputs: ForecastInputs) {
  return {
    source: inputs.source,
    recordedAt: inputs.recordedAt,
    fallbackReason: inputs.fallbackReason,
    synthetic: false,
  };
}

/** Forecast endpoints for the example tour. A POST for arbitrary tours follows once tour-contract parsing is merged. */
export function registerForecastRoutes(app: FastifyInstance, deps: ForecastDeps): void {
  const { tour } = deps;
  const localForecast = metNorway(deps.fetch);
  const google = googleWeather(deps.fetch, {
    apiKey: deps.googleWeatherKey ?? (() => process.env['GOOGLE_WEATHER_API_KEY'] || undefined),
    dailyLimit: Number(process.env['GOOGLE_WEATHER_DAILY_LIMIT']) || 400,
  });
  const plannedLocal = localClock(Date.parse(tour.stages[0]?.departureAt ?? tour.generatedAt), tour.timeZone);

  app.get<{
    Querystring: { source: SourceMode; pace: Pace; date?: string; time?: string; departureShiftMin: number };
  }>(
    '/forecast/example/start',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            source: sourceSchema,
            pace: paceSchema,
            date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
            time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' },
            departureShiftMin: { type: 'integer', minimum: -720, maximum: 720, default: 0 },
          },
        },
      },
    },
    async (request) => {
      const q = request.query;
      const inputs = await loadInputs(tour, { mode: q.source, fetch: deps.fetch, nowMs: deps.now(), recordedDir: deps.recordedDir, google });
      // Default: tomorrow, in the tour's zone, at the planned local start time.
      const date = q.date ?? addDays(localDate(inputs.nowMs, tour.timeZone), 1);
      const [hour, minute] = (q.time ?? plannedLocal).split(':').map(Number) as [number, number];
      const verdict = assessStart(
        { tour, models: inputs.models, bulletins: inputs.bulletins },
        { departureAt: zonedToUtc(date, hour, minute, tour.timeZone), departureShiftMin: q.departureShiftMin, pace: q.pace, now: inputs.nowMs },
      );
      return { ...sourceInfo(inputs), tourId: tour.id, verdict };
    },
  );

  // Any tour (a planned one): live sources only, since recordings exist for the example alone.
  app.post<{ Body: { tour: unknown; departureShiftMin?: number; pace?: Pace } }>(
    '/forecast/start',
    {
      bodyLimit: 8 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['tour'],
          properties: {
            tour: { type: 'object' },
            pace: paceSchema,
            departureShiftMin: { type: 'integer', minimum: -720, maximum: 720, default: 0 },
          },
        },
      },
    },
    async (request, reply) => {
      const parsed = parseTour(request.body.tour);
      if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'invalid-tour', outcome: parsed.outcome });
      const given = parsed.tour;
      const departureMs = Date.parse(given.stages[0]?.departureAt ?? given.generatedAt);
      const shift = request.body.departureShiftMin ?? 0;
      const now = deps.now();
      const options = { departureAt: departureMs, departureShiftMin: shift, pace: request.body.pace ?? 'normal', now } as const;
      const timeline = buildTimeline(given, options);
      const [inputs, localWeather] = await Promise.all([
        loadInputs(given, { mode: 'live', fetch: deps.fetch, nowMs: now, recordedDir: deps.recordedDir, departureMs: timeline.departureMs, arrivalMs: timeline.arrivalMs, google }),
        given.synthetic ? [] : localForecast(given, options, now),
      ]);
      const verdict = assessStart({ tour: given, models: inputs.models, bulletins: inputs.bulletins, localWeather }, options);
      return { ...sourceInfo(inputs), synthetic: given.synthetic, tourId: given.id, verdict };
    },
  );

  app.post<{ Body: { tour?: unknown } }>('/forecast/region', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const parsed = parseTour(request.body?.tour);
    if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'invalid-tour' });
    return reply.header('cache-control', 'no-store').send(await routeAlbina(deps.fetch, parsed.tour, deps.now()));
  });

  app.post<{ Body: { tour?: unknown } }>('/forecast/seasonal', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const parsed = parseTour(request.body?.tour);
    if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return reply.code(422).send({ error: 'invalid-tour' });
    return reply.header('cache-control', 'no-store').send(await seasonalForTour(parsed.tour, deps.fetch, deps.now()));
  });

  app.get<{ Querystring: { source: SourceMode; pace: Pace; days: number } }>(
    '/forecast/example/windows',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            source: sourceSchema,
            pace: paceSchema,
            days: { type: 'integer', minimum: 1, maximum: 15, default: 15 },
          },
        },
      },
    },
    async (request) => {
      const q = request.query;
      const inputs = await loadInputs(tour, { mode: q.source, fetch: deps.fetch, nowMs: deps.now(), recordedDir: deps.recordedDir, google });
      const result = findWindows(
        { tour, models: inputs.models, bulletins: inputs.bulletins },
        { now: inputs.nowMs, pace: q.pace, days: q.days },
      );
      const sample = result.candidates[0]?.verdict;
      return {
        ...sourceInfo(inputs),
        tourId: tour.id,
        pace: q.pace,
        windows: result.windows,
        days: result.days,
        // Full verdicts per start are available from /start; here only the outcome.
        candidates: result.candidates.map((candidate) => ({
          date: candidate.date,
          local: candidate.local,
          startAt: candidate.startAt,
          suggested: candidate.verdict.suggested,
          weakestSharePercent: candidate.verdict.weakest?.sharePercent ?? null,
          reasons: candidate.verdict.reasons.map((reason) => reason.code),
        })),
        models: sample?.models.map(({ evidenceId, modelName, product, runs, outcome, reason }) => ({
          evidenceId,
          modelName,
          product,
          runs,
          outcomeAtFirstStart: outcome,
          reason,
        })) ?? [],
        evidence: inputs.models.map((model) => model.evidence).concat(inputs.bulletins.map((bulletin) => bulletin.evidence)),
      };
    },
  );
}
