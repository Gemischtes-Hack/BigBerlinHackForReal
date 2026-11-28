import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { registerForecastRoutes } from './forecast/routes.ts';
import type { ForecastDeps } from './forecast/routes.ts';
// route-planning
import { registerPlanningRoutes } from './planning/routes.ts';
import { configFromEnv } from './planning/providers.ts';
// private-access
import { registerAuth, type AuthOptions } from './auth/routes.ts';
import { serveWeb } from './auth/static.ts';
// voice-input: Gradium speech-to-text proxy.
import { registerVoiceRoutes, type VoiceDeps } from './voice/routes.ts';
import { registerRegionalRoutes } from './regional/routes.ts';

/** The shared synthetic example from tour-contract. */
export function loadExampleTour(): Tour {
  return exampleTour;
}

export const RECORDED_DIR = new URL('../recorded/zermatt-schwarzsee/', import.meta.url).pathname;

export function buildApp(
  deps: Partial<ForecastDeps> & { voice?: Partial<VoiceDeps> } = {},
  access: { auth?: AuthOptions; webDist?: string } = {},
): FastifyInstance {
  const app = Fastify({ logger: false });
  if (access.auth) registerAuth(app, access.auth); // private-access: guards every later route
  if (access.webDist) serveWeb(app, access.webDist);
  app.get('/health', async () => ({ ok: true }));
  registerForecastRoutes(app, {
    tour: deps.tour ?? loadExampleTour(),
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    recordedDir: deps.recordedDir ?? RECORDED_DIR,
  });
  // route-planning
  registerPlanningRoutes(app, { config: configFromEnv(), fetch: (url, init) => fetch(url, init), now: deps.now ?? Date.now });
  registerVoiceRoutes(app, { apiKey: deps.voice?.apiKey ?? (() => process.env['GRADIUM_API_KEY']), fetch: deps.voice?.fetch ?? ((url, init) => fetch(url, init)) });
  registerRegionalRoutes(app, {
    // Overpass answers 406 without a User-Agent.
    fetch: deps.fetch ?? ((url, init) => fetch(url, { ...init, headers: { 'User-Agent': 'wander-prototype/0.0' } })),
    now: deps.now ?? Date.now,
    recordedDir: new URL('../recorded/regional/', import.meta.url).pathname,
  });
  return app;
}
