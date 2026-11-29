import type { FastifyInstance } from 'fastify';
import { toInstant } from '@wander/contracts';
import { GOOGLE_WEATHER_HOURLY_URL } from '../providers/google-weather.ts';
import { GRADIUM_TTS_URL } from '../voice/gradium.ts';
import type { SmsMode } from '../share/sms.ts';

export type PartnerState = 'ok' | 'test-mode' | 'off' | 'error';
export type PartnerId = 'distil' | 'gradium' | 'gemini' | 'google-weather' | 'google-cloud' | 'tavily' | 'vonage';

export interface PartnerStatus {
  id: PartnerId;
  name: string;
  role: string;
  state: PartnerState;
  /** Plain text for the jury; never a key, a number or a provider message body. */
  detail: string;
  checkedAt: string;
}

type StatusFetch = (url: string, init?: RequestInit) => Promise<Pick<Response, 'status' | 'ok' | 'json' | 'text' | 'arrayBuffer'>>;

export interface PartnerDeps {
  fetch: StatusFetch;
  now: () => number;
  env: NodeJS.ProcessEnv;
  smsMode: SmsMode;
  /** True when a cheap query against the account database works; absent when this instance has none. */
  probeDatabase?: (() => Promise<boolean>) | undefined;
  cacheMs?: number;
  /** The weather check spends one forecast call, so it is kept longer. */
  weatherCacheMs?: number;
  /** Tavily's usage endpoint is rate-limited, so its check is kept longer too. */
  tavilyCacheMs?: number;
}

export const TRAINED_MODEL_FILE = 'wander-lfm2.5-350m-r11-short-Q4_K_M.gguf';
export const DEFAULT_MODELS_BASE_URL = 'https://storage.googleapis.com/wander-bbh-2026-models/v1';
const TIMEOUT_MS = 5_000;

const PARTNERS: Record<PartnerId, { name: string; role: string }> = {
  distil: { name: 'Distil Labs', role: 'Trained on-device companion model' },
  gradium: { name: 'Gradium', role: 'Speech to text and voice (TTS)' },
  gemini: { name: 'Google Gemini', role: 'Route planning, briefing, online assist' },
  'google-weather': { name: 'Google Weather API', role: 'Hourly forecast along the route' },
  'google-cloud': { name: 'Google Cloud', role: 'Cloud Run, Cloud SQL, Storage, Secret Manager' },
  tavily: { name: 'Tavily', role: 'Web search for planning and gear prices' },
  vonage: { name: 'Vonage', role: 'SMS: shared plans and late-return alerts' },
};

type Check = Promise<{ state: PartnerState; detail: string }>;
const failure = (error: unknown) => (error instanceof Error && error.name === 'TimeoutError' ? 'no answer within 5 s' : 'not reachable');

async function distil(deps: PartnerDeps): Check {
  const base = (deps.env['MODELS_BASE_URL'] || DEFAULT_MODELS_BASE_URL).replace(/\/+$/, '');
  try {
    const response = await deps.fetch(`${base}/${TRAINED_MODEL_FILE}`, { headers: { range: 'bytes=0-3' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const magic = response.ok ? new TextDecoder().decode((await response.arrayBuffer()).slice(0, 4)) : '';
    if (magic === 'GGUF') return { state: 'ok', detail: `Model wander-lfm2.5-350m r11 (Q4_K_M GGUF) in the bucket; runs in the browser` };
    return { state: 'error', detail: `Model bucket answered ${response.status}` };
  } catch (error) {
    return { state: 'error', detail: `Model bucket ${failure(error)}` };
  }
}

async function gradium(deps: PartnerDeps): Check {
  const key = deps.env['GRADIUM_API_KEY'];
  if (!key) return { state: 'off', detail: 'No key on this server; offline voice (whisper, Phonon) still works' };
  try {
    // An empty request costs nothing: 422 means the key was accepted, 401 that it was not.
    const response = await deps.fetch(GRADIUM_TTS_URL, { method: 'POST', headers: { 'x-api-key': key, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 401 || response.status === 403) return { state: 'error', detail: 'Key rejected' };
    if (response.status === 422 || response.status === 400 || response.ok) return { state: 'ok', detail: 'Key accepted; speech to text and TTS reachable (EU)' };
    return { state: 'error', detail: `Gradium answered ${response.status}` };
  } catch (error) {
    return { state: 'error', detail: `Gradium ${failure(error)}` };
  }
}

async function gemini(deps: PartnerDeps): Check {
  const key = deps.env['GEMINI_API_KEY'];
  const model = deps.env['GEMINI_MODEL'] || 'gemini-3.8-flash';
  if (!key) return { state: 'off', detail: 'No key on this server; plans and briefings use fixed templates' };
  try {
    // Model metadata, not a generation: no tokens are spent.
    const response = await deps.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return { state: 'ok', detail: `Key valid; model ${model} available` };
    if (response.status === 400 || response.status === 401 || response.status === 403) return { state: 'error', detail: 'Key rejected' };
    return { state: 'error', detail: `Gemini answered ${response.status} for ${model}` };
  } catch (error) {
    return { state: 'error', detail: `Gemini ${failure(error)}` };
  }
}

async function googleWeather(deps: PartnerDeps): Check {
  const key = deps.env['GOOGLE_WEATHER_API_KEY'];
  if (!key) return { state: 'off', detail: 'No key on this server; the forecast uses the Open-Meteo ensembles alone' };
  try {
    // One hour at the Kesch-Trek start (Bergün), the demo region.
    const url = `${GOOGLE_WEATHER_HOURLY_URL}?location.latitude=46.63&location.longitude=9.75&hours=1&pageSize=1&unitsSystem=METRIC`;
    const response = await deps.fetch(url, { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return { state: 'error', detail: response.status === 403 || response.status === 401 ? 'Key rejected' : `Weather API answered ${response.status}` };
    const body = (await response.json().catch(() => ({}))) as { forecastHours?: { temperature?: { degrees?: number } }[] };
    const degrees = body.forecastHours?.[0]?.temperature?.degrees;
    return { state: 'ok', detail: `Forecast call answered${typeof degrees === 'number' ? ` (Bergün next hour ${Math.round(degrees)} °C)` : ''}` };
  } catch (error) {
    return { state: 'error', detail: `Weather API ${failure(error)}` };
  }
}

async function cloudRegion(deps: PartnerDeps): Promise<string | null> {
  if (!deps.env['K_SERVICE']) return null;
  try {
    const response = await deps.fetch('http://metadata.google.internal/computeMetadata/v1/instance/region', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(1_500) });
    return response.ok ? ((await response.text()).split('/').pop() ?? null) : null;
  } catch {
    return null;
  }
}

async function googleCloud(deps: PartnerDeps): Check {
  const service = deps.env['K_SERVICE'];
  const databaseUrl = deps.env['DATABASE_URL'] ?? '';
  const database = databaseUrl.includes('/cloudsql/') ? 'Cloud SQL (PostgreSQL)' : databaseUrl ? 'PostgreSQL' : 'embedded PostgreSQL';
  let connected: boolean | null = null;
  if (deps.probeDatabase) connected = await deps.probeDatabase().catch(() => false);
  const db = connected === null ? `${database}: not checked by this instance` : `${database} ${connected ? 'connected' : 'not reachable'}`;
  if (!service) return { state: 'off', detail: `Not on Cloud Run (local run) · ${db}` };
  const region = await cloudRegion(deps);
  const revision = deps.env['K_REVISION'] ?? 'unknown revision';
  return { state: connected === false ? 'error' : 'ok', detail: `Cloud Run ${service}${region ? ` in ${region}` : ''}, revision ${revision} · ${db}` };
}

async function tavily(deps: PartnerDeps): Check {
  const key = deps.env['TAVILY_API_KEY'];
  if (!key) return { state: 'off', detail: 'No key on this server; planning runs without web sources' };
  try {
    // The usage endpoint checks the key without spending a search credit.
    const response = await deps.fetch('https://api.tavily.com/usage', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return { state: 'ok', detail: 'Key valid; web search ready' };
    if (response.status === 401 || response.status === 403) return { state: 'error', detail: 'Key rejected' };
    // The usage endpoint has its own tight rate limit; searches keep working when it answers 429.
    if (response.status === 429) return { state: 'ok', detail: 'Key configured; usage check rate-limited, web search not affected' };
    return { state: 'error', detail: `Tavily answered ${response.status}` };
  } catch (error) {
    return { state: 'error', detail: `Tavily ${failure(error)}` };
  }
}

async function vonage(deps: PartnerDeps): Check {
  const key = deps.env['VONAGE_API_KEY'];
  const secret = deps.env['VONAGE_API_SECRET'];
  const live = deps.smsMode === 'live';
  if (!key || !secret) return { state: 'test-mode', detail: 'SMS in test mode: messages are logged, none is sent (no Vonage keys on this server)' };
  let accepted: boolean | null = null;
  let status = 0;
  try {
    // The balance lookup checks the credentials and sends nothing.
    const query = new URLSearchParams({ api_key: key, api_secret: secret });
    const response = await deps.fetch(`https://rest.nexmo.com/account/get-balance?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    accepted = response.ok ? true : response.status === 401 || response.status === 403 ? false : null;
  } catch {
    accepted = null;
  }
  const keys = accepted === true ? 'keys configured and accepted' : accepted === false ? 'keys configured, rejected by Vonage' : `keys configured, Vonage ${status ? `answered ${status}` : 'not reachable'}`;
  if (!live) return { state: 'test-mode', detail: `SMS in test mode: messages are logged, none is sent · ${keys}` };
  return accepted === true ? { state: 'ok', detail: `SMS live · ${keys}` } : { state: 'error', detail: `SMS live, but ${keys}` };
}

const CHECKS: Record<PartnerId, (deps: PartnerDeps) => Check> = {
  distil,
  gradium,
  gemini,
  'google-weather': googleWeather,
  'google-cloud': googleCloud,
  tavily,
  vonage,
};

/** Checks every partner, each result kept for `cacheMs` (60 s; weather and Tavily 10 min). Concurrent callers share one run. */
export function partnerChecker(deps: PartnerDeps) {
  const cacheMs = deps.cacheMs ?? 60_000;
  const weatherMs = deps.weatherCacheMs ?? 10 * 60_000;
  const tavilyMs = deps.tavilyCacheMs ?? 10 * 60_000;
  const keepMs = (id: PartnerId) => id === 'google-weather' ? weatherMs : id === 'tavily' ? tavilyMs : cacheMs;
  const cached = new Map<PartnerId, { at: number; status: PartnerStatus; pending?: Promise<PartnerStatus> }>();

  const one = (id: PartnerId): Promise<PartnerStatus> => {
    const now = deps.now();
    const hit = cached.get(id);
    if (hit?.pending) return hit.pending;
    if (hit && now - hit.at < keepMs(id)) return Promise.resolve(hit.status);
    const pending = CHECKS[id](deps)
      .catch(() => ({ state: 'error' as const, detail: 'Check failed' }))
      .then((result) => {
        const status: PartnerStatus = { id, ...PARTNERS[id], ...result, checkedAt: toInstant(deps.now()) };
        cached.set(id, { at: deps.now(), status });
        return status;
      });
    cached.set(id, { at: hit?.at ?? 0, status: hit?.status ?? { id, ...PARTNERS[id], state: 'off', detail: '', checkedAt: toInstant(now) }, pending });
    return pending;
  };

  return async (): Promise<{ checkedAt: string; partners: PartnerStatus[] }> => {
    const partners = await Promise.all((Object.keys(CHECKS) as PartnerId[]).map(one));
    return { checkedAt: toInstant(deps.now()), partners };
  };
}

export function registerPartnerRoutes(app: FastifyInstance, deps: PartnerDeps): void {
  const check = partnerChecker(deps);
  app.get('/partners/status', async (_request, reply) => reply.header('cache-control', 'no-store').send(await check()));
}
