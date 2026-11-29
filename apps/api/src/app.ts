import { registerMapRoutes } from './maps/routes.ts';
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
import { BETA_ACCESS_PATH, registerBetaAccess, type BetaOptions } from './auth/beta.ts';
import { registerAuth, type AuthOptions } from './auth/routes.ts';
import { serveWeb } from './auth/static.ts';
// voice-input: Gradium speech-to-text proxy.
import { registerVoiceRoutes, warmSpeech, type VoiceDeps } from './voice/routes.ts';
import { SpeechCache } from './voice/stream.ts';
import { registerRegionalRoutes } from './regional/routes.ts';
// community-routes
import { registerCommunityRoutes } from './community/routes.ts';
import type { CommunityDeps } from './community/routes.ts';
import { JsonFileStore } from './community/store.ts';
// trip-supplies: profile, "Mein Gear", gear tiers and meal plans per account.
import { registerSuppliesRoutes, type SuppliesDeps } from './supplies/routes.ts';
import { JsonProfileStore } from './supplies/store.ts';
// share-tour-plan: read-only plan links and messages to the emergency contact.
import { registerShareRoutes } from './share/routes.ts';
import { smsFromEnv, type SmsSender } from './share/sms.ts';
import { MemoryShareStore, type ShareStore } from './persistence/shares.ts';
import type { TourStore } from './persistence/tours.ts';
// tour-briefing: Gemini rephrases stored facts; the template answers otherwise.
import { registerBriefingRoutes, type BriefingDeps } from './briefing/routes.ts';
// partner-integration: health of every partner, late-return alerts (Vonage), online assist (Gemini).
import { registerPartnerRoutes } from './partners/status.ts';
import { registerAlertRoutes, startAlertScheduler } from './alerts/routes.ts';
import { MemoryAlertStore, type AlertStore } from './alerts/store.ts';
import { registerOnlineAssistRoutes } from './companion/online.ts';
import { registerSecurityHeaders } from './security-headers.ts';

/** The shared synthetic example from tour-contract. */
export function loadExampleTour(): Tour {
  return exampleTour;
}

export const RECORDED_DIR = new URL('../recorded/zermatt-schwarzsee/', import.meta.url).pathname;

export const COMMUNITY_STORE_PATH = process.env['COMMUNITY_STORE_PATH'] ?? new URL('../data/community-routes.json', import.meta.url).pathname;

export const PROFILE_STORE_PATH = process.env['PROFILE_STORE_PATH'] ?? new URL('../data/profiles.json', import.meta.url).pathname;

export function buildApp(
  deps: Partial<ForecastDeps> & { voice?: Partial<VoiceDeps>; briefing?: Partial<Pick<BriefingDeps, 'config' | 'fetch'>> } = {},
  access: { auth?: AuthOptions; beta?: BetaOptions; webDist?: string; tours?: TourStore; shares?: ShareStore; sms?: SmsSender; alerts?: AlertStore; alertIntervalMs?: number; probeDatabase?: () => Promise<boolean> } = {},
  community: Partial<CommunityDeps> = {},
  supplies: Partial<SuppliesDeps> = {},
): FastifyInstance {
  // The web app calls every API route as `/api/<route>` (dev proxy and hosted alike); the account flow keeps its prefix.
  const app = Fastify({
    logger: false,
    rewriteUrl: (request) => {
      const url = request.url ?? '/';
      return url.startsWith('/api/') && !url.startsWith('/api/auth/') && url.split('?')[0] !== BETA_ACCESS_PATH ? url.slice(4) : url;
    },
  });
  registerSecurityHeaders(app);
  if (access.beta) registerBetaAccess(app, access.beta);
  if (access.auth) registerAuth(app, access.auth); // private-access: guards every later route
  if (access.webDist) serveWeb(app, access.webDist);
  app.get('/health', async () => ({ ok: true }));
  registerMapRoutes(app);
  registerForecastRoutes(app, {
    tour: deps.tour ?? loadExampleTour(),
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    recordedDir: deps.recordedDir ?? RECORDED_DIR,
    ...(deps.googleWeatherKey ? { googleWeatherKey: deps.googleWeatherKey } : {}),
  });
  // route-planning
  registerPlanningRoutes(app, { config: configFromEnv(), fetch: (url, init) => fetch(url, init), now: deps.now ?? Date.now }, access.tours);
  const voice: VoiceDeps = {
    apiKey: deps.voice?.apiKey ?? (() => process.env['GRADIUM_API_KEY']),
    fetch: deps.voice?.fetch ?? ((url, init) => fetch(url, init)),
    cache: deps.voice?.cache ?? new SpeechCache(deps.now ?? Date.now),
  };
  registerBriefingRoutes(app, {
    config: deps.briefing?.config ?? configFromEnv(),
    fetch: deps.briefing?.fetch ?? ((url, init) => fetch(url, init)),
    now: deps.now ?? Date.now,
    tours: access.tours,
    warmSpeech: (text, lang) => warmSpeech(voice, text, lang),
  });
  registerVoiceRoutes(app, voice);
  registerRegionalRoutes(app, {
    // Overpass answers 406 without a User-Agent.
    fetch: deps.fetch ?? ((url, init) => fetch(url, { ...init, headers: { 'User-Agent': 'wander-prototype/0.0' } })),
    now: deps.now ?? Date.now,
    recordedDir: new URL('../recorded/regional/', import.meta.url).pathname,
  });
  registerCommunityRoutes(app, {
    store: community.store ?? new JsonFileStore(COMMUNITY_STORE_PATH),
    defaultTour: community.defaultTour ?? loadExampleTour(),
    now: community.now ?? Date.now,
  });
  // trip-supplies: needs `request.account` from registerAuth; answers 401 without it.
  const profiles = supplies.store ?? new JsonProfileStore(PROFILE_STORE_PATH);
  registerSuppliesRoutes(app, {
    config: supplies.config ?? configFromEnv(),
    fetch: supplies.fetch ?? ((url, init) => fetch(url, init)),
    store: profiles,
    now: supplies.now ?? deps.now ?? Date.now,
    ...(access.tours ? { tours: access.tours } : {}),
    ...(supplies.maxResearch ? { maxResearch: supplies.maxResearch } : {}),
  });
  const sms = access.sms ?? smsFromEnv();
  registerShareRoutes(app, {
    store: access.shares ?? new MemoryShareStore(),
    tours: access.tours,
    profiles,
    sms,
    now: deps.now ?? Date.now,
    publicUrl: process.env['WANDER_PUBLIC_URL'],
  });
  const alerts = { store: access.alerts ?? new MemoryAlertStore(), tours: access.tours, sms, now: deps.now ?? Date.now };
  registerAlertRoutes(app, alerts);
  // Only an instance with accounts can hold alerts; 0 turns the timer off (tests).
  if (access.tours && access.alertIntervalMs !== 0) {
    const stop = startAlertScheduler(alerts, access.alertIntervalMs);
    app.addHook('onClose', async () => stop());
  }
  registerOnlineAssistRoutes(app, { config: configFromEnv(), fetch: (url, init) => fetch(url, init), now: deps.now ?? Date.now });
  registerPartnerRoutes(app, {
    fetch: (url, init) => fetch(url, init),
    now: deps.now ?? Date.now,
    env: process.env,
    smsMode: sms.mode,
    probeDatabase: access.probeDatabase ?? (access.tours ? async () => { await access.tours!.list('partner-status-probe', 0); return true; } : undefined),
  });
  return app;
}
