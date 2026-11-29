import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Fetch } from '../providers/open-meteo.ts';
import { assemble, fetchRaw, readRecorded } from './evidence.ts';
import type { RawRegional, SourceMode } from './evidence.ts';
import { PRESETS } from './presets.ts';
import { SLF_BULLETIN_URL } from '../providers/slf.ts';
import { bulletinsForRegions, REGION_ID } from './slf-regions.ts';

export interface RegionalDeps {
  fetch: Fetch;
  now: () => number;
  /** Folder with one recording per preset. */
  recordedDir: string;
}

const LIVE_CACHE_MS = 10 * 60_000;

const allFailed = (raw: RawRegional): boolean => raw.warning.slf === null && raw.warning.albina === null && raw.overpass === null;

export function registerRegionalRoutes(app: FastifyInstance, deps: RegionalDeps): void {
  const cache = new Map<string, { atMs: number; raw: RawRegional }>();
  app.get('/regional/presets', async () => Object.values(PRESETS).map(({ id, label, synthetic }) => ({ id, label, synthetic })));

  // The current SLF bulletin for named warning regions (the field companion refreshes its stored one with it).
  let slf: { atMs: number; body: unknown } | null = null;
  app.get<{ Querystring: { regions: string } }>(
    '/regional/slf',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['regions'],
          properties: { regions: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const ids = [...new Set(request.query.regions.split(','))].filter((id) => REGION_ID.test(id)).slice(0, 12);
      if (ids.length === 0) return reply.code(400).send({ error: 'no_regions' });
      const nowMs = deps.now();
      try {
        if (slf === null || nowMs - slf.atMs >= LIVE_CACHE_MS) {
          const response = await deps.fetch(SLF_BULLETIN_URL, { signal: AbortSignal.timeout(20_000) });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          slf = { atMs: nowMs, body: await response.json() };
        }
        const bulletins = bulletinsForRegions(slf.body, ids);
        return reply.header('cache-control', 'no-store').send({
          providerName: 'WSL-Institut für Schnee- und Lawinenforschung SLF',
          sourceUrl: SLF_BULLETIN_URL,
          checkedAt: new Date(slf.atMs).toISOString(),
          bulletins,
        });
      } catch {
        return reply.code(502).header('cache-control', 'no-store').send({ error: 'slf_unreachable' });
      }
    },
  );

  app.get<{ Params: { preset: string }; Querystring: { source: SourceMode } }>(
    '/regional/:preset',
    {
      schema: {
        params: { type: 'object', properties: { preset: { type: 'string', enum: Object.keys(PRESETS) } }, required: ['preset'] },
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { source: { type: 'string', enum: ['live', 'recorded', 'auto'], default: 'auto' } },
        },
      },
    },
    async (request, reply) => {
      const preset = PRESETS[request.params.preset];
      if (preset === undefined) return reply.code(404).send({ error: 'unknown preset' });
      const mode = request.query.source;
      const recorded = () => readRecorded(join(deps.recordedDir, preset.id));

      if (mode === 'recorded') {
        const rec = recorded();
        if (rec === null) return reply.code(404).send({ error: 'No recording for this route.' });
        return { source: 'recorded', recordedAt: rec.meta.recordedAt, fallbackReason: null, ...assemble(preset, rec.raw, Date.parse(rec.meta.recordedAt)) };
      }

      const nowMs = deps.now();
      const hit = cache.get(preset.id);
      const raw = hit !== undefined && nowMs - hit.atMs < LIVE_CACHE_MS ? hit.raw : await fetchRaw(deps.fetch, preset.line);
      const atMs = hit !== undefined && hit.raw === raw ? hit.atMs : nowMs;
      if (mode === 'auto' && allFailed(raw)) {
        const rec = recorded();
        if (rec !== null) {
          return {
            source: 'recorded',
            recordedAt: rec.meta.recordedAt,
            fallbackReason: 'No source was reachable. Showing the recording.',
            ...assemble(preset, rec.raw, Date.parse(rec.meta.recordedAt)),
          };
        }
      }
      if (!allFailed(raw)) cache.set(preset.id, { atMs, raw });
      return { source: 'live', recordedAt: null, fallbackReason: null, ...assemble(preset, raw, atMs) };
    },
  );
}
