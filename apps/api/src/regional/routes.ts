import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Fetch } from '../providers/open-meteo.ts';
import { assemble, fetchRaw, readRecorded } from './evidence.ts';
import type { RawRegional, SourceMode } from './evidence.ts';
import { PRESETS } from './presets.ts';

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
  // Public bulletin and map data only, so the web dev server may read it from another port.
  app.addHook('onSend', async (request, reply) => {
    if (request.url.startsWith('/regional')) reply.header('access-control-allow-origin', '*');
  });

  app.get('/regional/presets', async () => Object.values(PRESETS).map(({ id, label, synthetic }) => ({ id, label, synthetic })));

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
        if (rec === null) return reply.code(404).send({ error: 'Keine Aufzeichnung für diese Route.' });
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
            fallbackReason: 'Keine Quelle war erreichbar. Gezeigt wird die Aufzeichnung.',
            ...assemble(preset, rec.raw, Date.parse(rec.meta.recordedAt)),
          };
        }
      }
      if (!allFailed(raw)) cache.set(preset.id, { atMs, raw });
      return { source: 'live', recordedAt: null, fallbackReason: null, ...assemble(preset, raw, atMs) };
    },
  );
}
