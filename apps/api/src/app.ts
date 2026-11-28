import { readFileSync } from 'node:fs';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { Tour } from '@wander/forecast';
import { registerForecastRoutes } from './forecast/routes.ts';
import type { ForecastDeps } from './forecast/routes.ts';

/** TEMPORARY (design.md P2): the example comes from @wander/contracts/fixtures once tour-contract merges. */
export function loadExampleTour(): Tour {
  const url = new URL('../../../packages/forecast/fixtures/zermatt-schwarzsee.tour.json', import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Tour;
}

export const RECORDED_DIR = new URL('../recorded/zermatt-schwarzsee/', import.meta.url).pathname;

export function buildApp(deps: Partial<ForecastDeps> = {}): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get('/health', async () => ({ ok: true }));
  registerForecastRoutes(app, {
    tour: deps.tour ?? loadExampleTour(),
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    recordedDir: deps.recordedDir ?? RECORDED_DIR,
  });
  return app;
}
