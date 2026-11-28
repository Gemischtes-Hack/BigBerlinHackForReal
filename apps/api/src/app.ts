import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { registerForecastRoutes } from './forecast/routes.ts';
import type { ForecastDeps } from './forecast/routes.ts';
// community-routes
import { registerCommunityRoutes } from './community/routes.ts';
import type { CommunityDeps } from './community/routes.ts';
import { JsonFileStore } from './community/store.ts';

/** The shared synthetic example from tour-contract. */
export function loadExampleTour(): Tour {
  return exampleTour;
}

export const RECORDED_DIR = new URL('../recorded/zermatt-schwarzsee/', import.meta.url).pathname;

export const COMMUNITY_STORE_PATH = process.env['COMMUNITY_STORE_PATH'] ?? new URL('../data/community-routes.json', import.meta.url).pathname;

export function buildApp(deps: Partial<ForecastDeps> = {}, community: Partial<CommunityDeps> = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ ok: true }));
  registerForecastRoutes(app, {
    tour: deps.tour ?? loadExampleTour(),
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    recordedDir: deps.recordedDir ?? RECORDED_DIR,
  });
  registerCommunityRoutes(app, {
    store: community.store ?? new JsonFileStore(COMMUNITY_STORE_PATH),
    defaultTour: community.defaultTour ?? loadExampleTour(),
    now: community.now ?? Date.now,
  });
  return app;
}
