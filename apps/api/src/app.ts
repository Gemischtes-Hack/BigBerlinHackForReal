import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { registerForecastRoutes } from './forecast/routes.ts';
import type { ForecastDeps } from './forecast/routes.ts';
// voice-input: Gradium speech-to-text proxy.
import { registerVoiceRoutes, type VoiceDeps } from './voice/routes.ts';

/** The shared synthetic example from tour-contract. */
export function loadExampleTour(): Tour {
  return exampleTour;
}

export const RECORDED_DIR = new URL('../recorded/zermatt-schwarzsee/', import.meta.url).pathname;

export function buildApp(deps: Partial<ForecastDeps> & { voice?: Partial<VoiceDeps> } = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ ok: true }));
  registerForecastRoutes(app, {
    tour: deps.tour ?? loadExampleTour(),
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    recordedDir: deps.recordedDir ?? RECORDED_DIR,
  });
  registerVoiceRoutes(app, { apiKey: deps.voice?.apiKey ?? (() => process.env['GRADIUM_API_KEY']), fetch: deps.voice?.fetch ?? ((url, init) => fetch(url, init)) });
  return app;
}
