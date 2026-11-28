import { haversineM, type Coord, type PlaceRef, type RawIntent } from '@wander/planning';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface PlanningConfig {
  geminiKey?: string | undefined;
  tavilyKey?: string | undefined;
  geminiModel: string;
  brouterUrl: string;
  photonUrl: string;
  nominatimUrl: string;
  timeoutMs: number;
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
    timeoutMs: Number(env['PLANNING_TIMEOUT_MS'] || 20000),
  };
}

function signal(parent: AbortSignal, ms: number): AbortSignal {
  return AbortSignal.any([parent, AbortSignal.timeout(ms)]);
}

const UA = { 'User-Agent': 'wander-hackathon-planner/0.1' };

const INTENT_PROMPT = (sentence: string, today: string) => `Heute ist ${today}. Extrahiere aus dem deutschen Wanderwunsch ein JSON-Objekt.
Felder (nur angeben, wenn der Satz es ausdrücklich oder eindeutig sagt, sonst null):
region (string, Ort/Gebiet), date (YYYY-MM-DD), lengthKm (number), ascentM (number), loop (boolean, Rundweg),
transport ("oepnv"|"auto"|"egal"), dog (boolean), destinations (Array von Eigennamen konkreter Ziele wie Hütten, Seen, Gipfel in Reihenfolge).
Gib nur JSON zurück. Satz: """${sentence.slice(0, 500)}"""`;

export async function geminiIntent(cfg: PlanningConfig, f: Fetch, sentence: string, today: string, abort: AbortSignal): Promise<RawIntent> {
  if (!cfg.geminiKey) throw new Error('Gemini nicht konfiguriert');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`;
  const res = await f(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: INTENT_PROMPT(sentence, today) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
    signal: signal(abort, cfg.timeoutMs),
  });
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '';
    throw new Error(`Gemini HTTP ${res.status} ${detail.slice(0, 80)}`.trim());
  }
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini ohne Antwort');
  const parsed = JSON.parse(text) as unknown;
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Gemini-Antwort kein Objekt');
  return parsed as RawIntent;
}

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
  note: 'Quelle gefunden – kein Beleg für Öffnung oder Zugang';
}

export async function tavilySources(
  cfg: PlanningConfig,
  f: Fetch,
  place: string,
  region: string,
  abort: AbortSignal,
  now: () => number,
): Promise<SourcePage[]> {
  if (!cfg.tavilyKey) throw new Error('Tavily nicht konfiguriert');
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
    .map((r) => ({ place, title: r.title ?? r.url, url: r.url, retrievedAt, note: 'Quelle gefunden – kein Beleg für Öffnung oder Zugang' as const }));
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
