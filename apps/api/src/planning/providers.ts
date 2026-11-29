import { haversineM, type Coord, type PlaceRef, type RawIntent } from '@wander/planning';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface PlanningConfig {
  geminiKey?: string | undefined;
  tavilyKey?: string | undefined;
  geminiModel: string;
  brouterUrl: string;
  photonUrl: string;
  nominatimUrl: string;
  overpassUrl: string;
  timeoutMs: number;
  /** Per Gemini call in the planning agent; tool-heavy turns take longer than intent extraction. */
  agentTimeoutMs: number;
  /** Upper bound of model turns per plan. */
  agentMaxSteps: number;
  /** After this long the agent is asked to submit what it has checked. */
  agentBudgetMs: number;
  /** After this long the agent is stopped and the rules plan; Cloud Run ends requests at 120 s. */
  agentDeadlineMs: number;
}

/** Server-only configuration. Key values never leave this module except in provider headers. */
export function configFromEnv(env: NodeJS.ProcessEnv = process.env): PlanningConfig {
  return {
    geminiKey: env['GEMINI_API_KEY'] || undefined,
    tavilyKey: env['TAVILY_API_KEY'] || undefined,
    geminiModel: env['GEMINI_MODEL'] || 'gemini-3.8-flash',
    brouterUrl: env['BROUTER_URL'] || 'https://brouter.de/brouter',
    photonUrl: env['PHOTON_URL'] || 'https://photon.komoot.io/api/',
    nominatimUrl: env['NOMINATIM_URL'] || 'https://nominatim.openstreetmap.org/search',
    overpassUrl: env['OVERPASS_URL'] || 'https://overpass-api.de/api/interpreter',
    timeoutMs: Number(env['PLANNING_TIMEOUT_MS'] || 20000),
    agentTimeoutMs: Number(env['PLANNING_AGENT_TIMEOUT_MS'] || 60000),
    agentMaxSteps: Number(env['PLANNING_AGENT_MAX_STEPS'] || 25),
    agentBudgetMs: Number(env['PLANNING_AGENT_BUDGET_MS'] || 60000),
    agentDeadlineMs: Number(env['PLANNING_AGENT_DEADLINE_MS'] || 80000),
  };
}

function signal(parent: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([parent, AbortSignal.timeout(ms)]);
}

const UA = { 'User-Agent': 'wander-hackathon-planner/0.1' };

const INTENT_PROMPT = (sentence: string, today: string) => `Today is ${today}. Extract a JSON object from the hiking request (English or German).
Fields (only fill in if the sentence says so explicitly or unambiguously, otherwise null):
region (string, place/area as named), date (YYYY-MM-DD), lengthKm (number), ascentM (number), loop (boolean, round trip),
transport ("oepnv" = public transport | "auto" = car | "egal" = any), dog (boolean), destinations (array of proper names of concrete destinations such as huts, lakes, peaks, in order),
days (number of hiking days, e.g. "3 days" = 3, "weekend" = 2, "day hike" = 1, "2 nights" = 3),
groupSize (people in total, e.g. "four of us" = 4, "with my wife" = 2, "with 2 kids" without further detail = 3),
children (boolean, children along). lengthKm and ascentM are per day.
Return JSON only. Sentence: """${sentence.slice(0, 500)}"""`;

/**
 * Reading the fields of one sentence needs little reasoning. With the
 * default thinking level Gemini 3 took 5 to 15 s and sometimes hit the
 * 20 s limit; at low it answers in 2 to 3 s with the same fields. Older
 * models do not accept the setting.
 */
const lowThinking = (model: string) => /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {};

export async function geminiIntent(cfg: PlanningConfig, f: Fetch, sentence: string, today: string, abort: AbortSignal): Promise<RawIntent> {
  if (!cfg.geminiKey) throw new Error('Gemini not configured');
  // A cut-off or malformed answer is asked for once more before the rules take over.
  try {
    return await geminiIntentOnce(cfg, f, sentence, today, abort);
  } catch (error) {
    if (abort.aborted || !(error instanceof IncompleteAnswer)) throw error;
    return geminiIntentOnce(cfg, f, sentence, today, abort);
  }
}

/** Gemini stopped early (token limit) or returned text that is not the JSON asked for. */
export class IncompleteAnswer extends Error {}

async function geminiIntentOnce(cfg: PlanningConfig, f: Fetch, sentence: string, today: string, abort: AbortSignal): Promise<RawIntent> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`;
  const res = await f(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey ?? '' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: INTENT_PROMPT(sentence, today) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: INTENT_MAX_TOKENS, ...lowThinking(cfg.geminiModel) },
    }),
    signal: signal(abort, cfg.timeoutMs),
  });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '';
    throw new Error(`Gemini HTTP ${res.status} ${detail.slice(0, 80)}`.trim());
  }
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] };
  const candidate = body.candidates?.[0];
  const text = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? '').join('').trim();
  if (!text) throw new IncompleteAnswer(`Gemini gave no answer${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new IncompleteAnswer(`Gemini answer was cut off${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}`);
  }
  if (typeof parsed !== 'object' || parsed === null) throw new IncompleteAnswer('Gemini answer is not an object');
  return parsed as RawIntent;
}

/** Generous limits: thinking tokens count against them, and a cut-off answer costs a whole retry. */
const INTENT_MAX_TOKENS = 4096;
const TURN_MAX_TOKENS = 32768;
/** Finish reasons after which the same turn is worth one more try. */
const RETRY_FINISH = new Set(['MAX_TOKENS', 'MALFORMED_FUNCTION_CALL', 'UNEXPECTED_TOOL_CALL', 'OTHER']);

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; osm_key?: string; osm_value?: string };
}

async function photon(
  cfg: PlanningConfig,
  f: Fetch,
  query: string,
  abort: AbortSignal,
  near?: [number, number],
  extra = '',
  maxKm = 20,
): Promise<PlaceRef | undefined> {
  const bias = near ? `&lon=${near[0]}&lat=${near[1]}&location_bias_scale=0.5&zoom=12` : '';
  const url = `${cfg.photonUrl}?q=${encodeURIComponent(query)}&lang=de&limit=5${bias}${extra}`;
  let res = await f(url, { headers: UA, signal: signal(abort, 6000) });
  // One bounded retry for the public instance's rate limiting.
  if (res.status === 503 || res.status === 429) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await f(url, { headers: UA, signal: signal(abort, cfg.timeoutMs) });
  }
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const body = (await res.json()) as { features: PhotonFeature[] };
  // With a reference point, only accept candidates within maxKm (namesakes elsewhere are common).
  const feature = near
    ? body.features.find((f) => haversineM(near, f.geometry.coordinates) <= maxKm * 1000)
    : body.features[0];
  if (!feature) return undefined;
  const [lon, lat] = feature.geometry.coordinates;
  return { name: feature.properties.name ?? query, lon, lat };
}

async function nominatim(
  cfg: PlanningConfig,
  f: Fetch,
  query: string,
  abort: AbortSignal,
  near: [number, number] | undefined,
  maxKm: number,
): Promise<PlaceRef | undefined> {
  const dLat = maxKm / 111;
  const dLon = dLat / Math.cos((near?.[1] ?? 0) * Math.PI / 180);
  const box = near ? `&viewbox=${near[0] - dLon},${near[1] + dLat},${near[0] + dLon},${near[1] - dLat}&bounded=1` : '';
  const url = `${cfg.nominatimUrl}?q=${encodeURIComponent(query)}&format=jsonv2&limit=5&accept-language=de${box}`;
  const res = await f(url, { headers: UA, signal: signal(abort, cfg.timeoutMs) });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const rows = (await res.json()) as { lat: string; lon: string; name?: string }[];
  const row = rows
    .map((r) => ({ name: r.name || query, lon: Number(r.lon), lat: Number(r.lat) }))
    .find((r) => !near || haversineM(near, [r.lon, r.lat]) <= maxKm * 1000);
  return row;
}

/** Photon first; Nominatim when Photon is unreachable or rate-limited. */
export async function geocode(
  cfg: PlanningConfig,
  f: Fetch,
  query: string,
  abort: AbortSignal,
  near?: [number, number],
  extra = '',
  maxKm = 20,
): Promise<PlaceRef | undefined> {
  try {
    return await photon(cfg, f, query, abort, near, extra, maxKm);
  } catch (error) {
    if (abort.aborted) throw error;
    return nominatim(cfg, f, extra.includes('restaurant') ? 'restaurant' : query, abort, near, maxKm);
  }
}

export interface RoutedTrack {
  coordinates: Coord[];
}

/** BRouter on the OSM trail network with the hiking-mountain profile. */
export async function brouter(cfg: PlanningConfig, f: Fetch, waypoints: [number, number][], alternativeIdx: number, abort: AbortSignal): Promise<RoutedTrack> {
  const lonlats = waypoints.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join('|');
  const url = `${cfg.brouterUrl}?lonlats=${lonlats}&profile=hiking-mountain&alternativeidx=${alternativeIdx}&format=geojson`;
  const res = await f(url, { headers: UA, signal: signal(abort, cfg.timeoutMs) });
  if (!res.ok) throw new Error(`BRouter HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const body = (await res.json()) as { features: { geometry: { coordinates: number[][] } }[] };
  const coords = body.features[0]?.geometry.coordinates ?? [];
  return { coordinates: coords.map((c) => [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0] as Coord) };
}

export interface SourcePage {
  place: string;
  title: string;
  url: string;
  retrievedAt: string;
  /** Always the same: a found page is context, never proof of opening or access. */
  note: 'Source found – not proof of opening or access';
}

export async function tavilySources(
  cfg: PlanningConfig,
  f: Fetch,
  place: string,
  region: string,
  abort: AbortSignal,
  now: () => number,
): Promise<SourcePage[]> {
  if (!cfg.tavilyKey) throw new Error('Tavily not configured');
  const res = await f('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.tavilyKey}` },
    body: JSON.stringify({ query: `${place} ${region} Wandern`, max_results: 3, search_depth: 'basic' }),
    signal: signal(abort, cfg.timeoutMs),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const body = (await res.json()) as { results?: { title?: string; url?: string }[] };
  const retrievedAt = new Date(now()).toISOString();
  return (body.results ?? [])
    .filter((r): r is { title?: string; url: string } => typeof r.url === 'string')
    .map((r) => ({ place, title: r.title ?? r.url, url: r.url, retrievedAt, note: 'Source found – not proof of opening or access' as const }));
}

/** IANA zone at a point, from Open-Meteo (`timezone=auto`). Null when the service does not answer. */
export async function timeZoneAt(cfg: PlanningConfig, f: Fetch, lon: number, lat: number, abort: AbortSignal): Promise<string | null> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1&current=temperature_2m`;
  try {
    const response = await f(url, { headers: UA, signal: signal(abort, cfg.timeoutMs) });
    if (!response.ok) return null;
    const zone = ((await response.json()) as { timezone?: unknown }).timezone;
    return typeof zone === 'string' && zone.includes('/') ? zone : null;
  } catch {
    return null;
  }
}

/* ---------- Planning agent: Gemini function calling and its data tools ---------- */

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; id?: string; response: Record<string, unknown> };
  thoughtSignature?: string;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** One generateContent turn with tools. The model's content is returned as-is (thought signatures included). */
export async function geminiTurn(
  cfg: PlanningConfig,
  f: Fetch,
  request: { system: string; contents: GeminiContent[]; tools: FunctionDeclaration[] },
  abort: AbortSignal,
  timeoutMs = cfg.agentTimeoutMs,
): Promise<{ content: GeminiContent; finishReason: string }> {
  if (!cfg.geminiKey) throw new Error('Gemini not configured');
  try {
    return await geminiTurnOnce(cfg, f, request, abort, timeoutMs);
  } catch (error) {
    if (abort.aborted || !(error instanceof IncompleteAnswer)) throw error;
    return geminiTurnOnce(cfg, f, request, abort, timeoutMs);
  }
}

async function geminiTurnOnce(
  cfg: PlanningConfig,
  f: Fetch,
  request: { system: string; contents: GeminiContent[]; tools: FunctionDeclaration[] },
  abort: AbortSignal,
  timeoutMs: number,
): Promise<{ content: GeminiContent; finishReason: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`;
  const res = await f(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey ?? '' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: request.system }] },
      contents: request.contents,
      tools: [{ functionDeclarations: request.tools }],
      toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
      generationConfig: { maxOutputTokens: TURN_MAX_TOKENS },
    }),
    signal: signal(abort, timeoutMs),
  });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '';
    throw new Error(`Gemini HTTP ${res.status} ${detail.slice(0, 80)}`.trim());
  }
  const body = (await res.json()) as { candidates?: { content?: GeminiContent; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  const candidate = body.candidates?.[0];
  const finishReason = candidate?.finishReason ?? '';
  const calls = candidate?.content?.parts?.some((part) => part.functionCall !== undefined) ?? false;
  if (!candidate?.content?.parts?.length || (!calls && RETRY_FINISH.has(finishReason))) {
    const why = body.promptFeedback?.blockReason ?? finishReason;
    if (body.promptFeedback?.blockReason) throw new Error(`Gemini gave no answer (${why})`);
    throw new IncompleteAnswer(`Gemini gave no answer${why ? ` (${why})` : ''}`);
  }
  return { content: { role: 'model', parts: candidate.content.parts }, finishReason };
}

export interface PlaceHit {
  name: string;
  kind: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  distanceKm?: number;
}

interface PhotonHitFeature {
  geometry: { coordinates: [number, number] };
  properties: { name?: string; osm_key?: string; osm_value?: string; county?: string; state?: string; country?: string; city?: string };
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Several Photon candidates for the agent, with their distance when a reference point is given. */
export async function searchPlaces(cfg: PlanningConfig, f: Fetch, query: string, abort: AbortSignal, near?: [number, number]): Promise<PlaceHit[]> {
  const bias = near ? `&lon=${near[0]}&lat=${near[1]}&location_bias_scale=0.4` : '';
  const url = `${cfg.photonUrl}?q=${encodeURIComponent(query)}&lang=de&limit=6${bias}`;
  let res = await f(url, { headers: UA, signal: signal(abort, 8000) });
  if (res.status === 503 || res.status === 429) {
    await new Promise((r) => setTimeout(r, 1500));
    res = await f(url, { headers: UA, signal: signal(abort, cfg.timeoutMs) });
  }
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const body = (await res.json()) as { features?: PhotonHitFeature[] };
  return (body.features ?? []).map((feature) => {
    const [lon, lat] = feature.geometry.coordinates;
    const p = feature.properties;
    return {
      name: p.name ?? query,
      kind: [p.osm_key, p.osm_value].filter(Boolean).join('='),
      region: [p.city, p.county, p.state].filter(Boolean).join(', '),
      country: p.country ?? '',
      lat: r5(lat),
      lon: r5(lon),
      ...(near ? { distanceKm: Math.round(haversineM(near, [lon, lat]) / 100) / 10 } : {}),
    };
  });
}

interface OverpassElement {
  id: number;
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Further public Overpass servers, asked when the configured one is slow or fails. */
const OVERPASS_MIRRORS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
/** Serves Switzerland only, but fast. */
const SWISS_OVERPASS = 'https://overpass.osm.ch/api/interpreter';
const OVERPASS_HEDGE_MS = 4000;

const inSwitzerland = ({ lat, lon }: { lat: number; lon: number }) => lon > 5.9 && lon < 10.5 && lat > 45.8 && lat < 47.85;

/**
 * Hedged like the terrain check: the next server is asked when the earlier
 * ones have not answered within a few seconds, or at once when they failed.
 * The public main server often runs into its time limit.
 */
async function overpass(cfg: PlanningConfig, f: Fetch, query: string, abort: AbortSignal, near?: { lat: number; lon: number }): Promise<{ elements?: OverpassElement[] }> {
  const servers = [...new Set([cfg.overpassUrl, ...(near && inSwitzerland(near) ? [SWISS_OVERPASS] : []), ...OVERPASS_MIRRORS])];
  const won = new AbortController();
  const budget = AbortSignal.any([signal(abort, 30000), won.signal]);
  let failures = 0;
  const waiting: (() => void)[] = [];
  const wake = () => waiting.splice(0).forEach((resume) => resume());
  budget.addEventListener('abort', wake);
  const turn = (i: number) => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, i * OVERPASS_HEDGE_MS);
    const check = () => {
      if (failures >= i || budget.aborted) {
        clearTimeout(timer);
        resolve();
      } else waiting.push(check);
    };
    check();
  });
  const attempts = servers.map(async (server, i) => {
    await turn(i);
    budget.throwIfAborted();
    try {
      const res = await f(server, {
        method: 'POST',
        headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: budget,
      });
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const body = (await res.json()) as { elements?: OverpassElement[] };
      won.abort();
      return body;
    } catch (error) {
      failures += 1;
      wake();
      throw error;
    }
  });
  try {
    return await Promise.any(attempts);
  } catch (error) {
    abort.throwIfAborted();
    throw (error as AggregateError).errors?.[0] ?? error;
  }
}

export interface Trail {
  name: string;
  network: string;
  distanceKm?: string;
  from?: string;
  to?: string;
}

/** Named hiking route relations (long-distance and stage trails) in a box, at most about 1° wide. */
export async function findLongTrails(
  cfg: PlanningConfig,
  f: Fetch,
  box: { south: number; west: number; north: number; east: number },
  abort: AbortSignal,
): Promise<Trail[]> {
  const midLat = (box.south + box.north) / 2;
  const midLon = (box.west + box.east) / 2;
  const half = (a: number, b: number) => Math.min(Math.abs(b - a) / 2, 0.5);
  const dLat = half(box.south, box.north);
  const dLon = half(box.west, box.east);
  const bbox = [midLat - dLat, midLon - dLon, midLat + dLat, midLon + dLon].map((n) => n.toFixed(4)).join(',');
  const q = `[out:json][timeout:25];relation["route"="hiking"]["name"]["network"~"^(iwn|nwn|rwn)$"](${bbox});out tags 40;`;
  const body = await overpass(cfg, f, q, abort, { lat: midLat, lon: midLon });
  const seen = new Set<string>();
  return (body.elements ?? []).flatMap((e): Trail[] => {
    const t = e.tags ?? {};
    const name = t['name'];
    if (!name || seen.has(name)) return [];
    seen.add(name);
    return [
      {
        name,
        network: t['network'] ?? '',
        ...(t['distance'] ? { distanceKm: t['distance'] } : {}),
        ...(t['from'] ? { from: t['from'] } : {}),
        ...(t['to'] ? { to: t['to'] } : {}),
      },
    ];
  });
}

export const LODGING_KINDS = ['alpine_hut', 'wilderness_hut', 'hotel', 'guest_house', 'hostel', 'camp_site'] as const;
export type LodgingKind = (typeof LODGING_KINDS)[number];

export interface Lodging {
  name: string;
  kind: LodgingKind;
  lat: number;
  lon: number;
  elevationM?: number;
  distanceKm: number;
  operator?: string;
  website?: string;
  openingHours?: string;
}

const kindRank = (k: LodgingKind) => (k === 'alpine_hut' ? 0 : k === 'wilderness_hut' ? 1 : 2);

/** Huts, inns and campsites near a point (OpenStreetMap). Opening and booking are never confirmed by this. */
export async function findLodging(
  cfg: PlanningConfig,
  f: Fetch,
  at: { lat: number; lon: number },
  radiusKm: number,
  abort: AbortSignal,
  kinds: readonly string[] = LODGING_KINDS,
): Promise<Lodging[]> {
  const wanted = LODGING_KINDS.filter((k) => kinds.includes(k));
  const radius = Math.round(Math.min(Math.max(radiusKm, 0.5), 15) * 1000);
  const q = `[out:json][timeout:25];nwr["tourism"~"^(${(wanted.length ? wanted : LODGING_KINDS).join('|')})$"]["name"](around:${radius},${at.lat},${at.lon});out center tags 60;`;
  const body = await overpass(cfg, f, q, abort, at);
  return (body.elements ?? [])
    .flatMap((e): Lodging[] => {
      const lat = e.lat ?? e.center?.lat;
      const lon = e.lon ?? e.center?.lon;
      const t = e.tags ?? {};
      const name = t['name'];
      if (lat === undefined || lon === undefined || !name) return [];
      const ele = Number(t['ele']);
      const website = t['website'] ?? t['contact:website'];
      return [
        {
          name,
          kind: t['tourism'] as LodgingKind,
          lat: r5(lat),
          lon: r5(lon),
          ...(t['ele'] && Number.isFinite(ele) ? { elevationM: Math.round(ele) } : {}),
          distanceKm: Math.round(haversineM([at.lon, at.lat], [lon, lat]) / 100) / 10,
          ...(t['operator'] ? { operator: t['operator'] } : {}),
          ...(website ? { website } : {}),
          ...(t['opening_hours'] ? { openingHours: t['opening_hours'] } : {}),
        },
      ];
    })
    .sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.distanceKm - b.distanceKm)
    .slice(0, 15);
}

export interface WebHit {
  title: string;
  url: string;
  snippet: string;
}

/** Tavily web search for the agent (hut season, closures). A page is context, never proof. */
export async function tavilySearch(cfg: PlanningConfig, f: Fetch, query: string, abort: AbortSignal): Promise<WebHit[]> {
  if (!cfg.tavilyKey) throw new Error('Tavily not configured');
  const res = await f('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.tavilyKey}` },
    body: JSON.stringify({ query: query.slice(0, 300), max_results: 4, search_depth: 'basic' }),
    signal: signal(abort, cfg.timeoutMs),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const body = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return (body.results ?? [])
    .filter((r): r is { title?: string; url: string; content?: string } => typeof r.url === 'string')
    .map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: (r.content ?? '').slice(0, 400) }));
}
