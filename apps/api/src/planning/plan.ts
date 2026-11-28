import {
  buildAlternative,
  distinct,
  haversineM,
  rankByLength,
  normalizeIntent,
  offset,
  reverseAlternative,
  ruleIntent,
  summarize,
  type Alternative,
  type Intent,
  type PlaceRef,
  type Plan,
  type RevisionAction,
} from '@wander/planning';
import { randomBytes } from 'node:crypto';
import type { Tour } from '@wander/contracts';
import { addDays, localDate, zonedToUtc } from '@wander/forecast';
import { tourFromAlternative } from '@wander/planning';
import { enrichTour } from './enrich.ts';
import { brouter, geminiIntent, geocode, tavilySources, timeZoneAt, type Fetch, type PlanningConfig, type SourcePage } from './providers.ts';

export interface PlanningDeps {
  config: PlanningConfig;
  fetch: Fetch;
  now: () => number;
}

export type Progress = (step: string, detail?: string) => void;

export interface PlanResult extends Plan {
  intentSource: 'gemini' | 'regeln';
  notes: string[];
  places: PlaceRef[];
  start: PlaceRef;
  evidence: { status: 'ok' | 'unavailable'; reason?: string; sources: SourcePage[] };
}

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

export async function extractIntent(deps: PlanningDeps, sentence: string, abort: AbortSignal, notes: string[]) {
  const day = today(deps.now());
  try {
    return { intent: normalizeIntent(await geminiIntent(deps.config, deps.fetch, sentence, day, abort), day), source: 'gemini' as const };
  } catch (error) {
    if (abort.aborted) throw error;
    notes.push(`Gemini nicht verfügbar (${(error as Error).message}); Felder aus Regeln gelesen.`);
    return { intent: normalizeIntent(ruleIntent(sentence, day), day), source: 'regeln' as const };
  }
}

async function findStart(deps: PlanningDeps, intent: Intent, abort: AbortSignal): Promise<PlaceRef> {
  const region = await geocode(deps.config, deps.fetch, intent.region.value, abort);
  if (!region) throw new Error(`Region „${intent.region.value}“ nicht gefunden`);
  if (intent.transport.value === 'oepnv') {
    const station = await geocode(deps.config, deps.fetch, `Bahnhof ${intent.region.value}`, abort, [region.lon, region.lat], '&osm_tag=railway:station').catch(() => undefined);
    if (station) return station;
  }
  return region;
}

function waypointSets(intent: Intent, start: PlaceRef, places: PlaceRef[]): [number, number][][] {
  const s: [number, number] = [start.lon, start.lat];
  if (places.length > 0) {
    const via = places.map((p) => [p.lon, p.lat] as [number, number]);
    const route = [s, ...via, ...(intent.loop.value ? [s] : [])];
    return [route, route, route, route];
  }
  // No named destination: probe three directions on the trail network.
  const target = intent.lengthKm.value * 1000;
  return [0, 120, 240].map((bearing) => {
    if (!intent.loop.value) return [s, offset(s, target / 1.3, bearing)];
    const r = target / 3 / 1.25;
    return [s, offset(s, r, bearing), offset(s, r, bearing + 60), s];
  });
}

export async function planRoutes(
  deps: PlanningDeps,
  intent: Intent,
  abort: AbortSignal,
  progress: Progress,
  known?: { start: PlaceRef; places: PlaceRef[] },
): Promise<Pick<PlanResult, 'alternatives' | 'places' | 'start' | 'evidence'> & { notes: string[] }> {
  const notes: string[] = [];
  progress('geocoding', intent.region.value);
  const start = known?.start ?? (await findStart(deps, intent, abort));
  const places: PlaceRef[] = known ? [...known.places] : [];
  for (const name of known ? [] : intent.destinations.value) {
    const near: [number, number] = [start.lon, start.lat];
    const stem = name.replace(/(hütte|haus|alm)$/i, '');
    const place =
      (await geocode(deps.config, deps.fetch, name, abort, near).catch(() => undefined)) ??
      (stem !== name ? await geocode(deps.config, deps.fetch, stem, abort, near).catch(() => undefined) : undefined);
    if (place) places.push({ ...place, name });
    else notes.push(`Ziel „${name}“ nicht gefunden; Route ohne dieses Ziel.`);
  }

  const evidencePromise = (async (): Promise<PlanResult['evidence']> => {
    const names = intent.destinations.value;
    if (names.length === 0) return { status: 'ok', sources: [] };
    try {
      const lists = await Promise.all(names.map((n) => tavilySources(deps.config, deps.fetch, n, intent.region.value, abort, deps.now)));
      return { status: 'ok', sources: lists.flat() };
    } catch (error) {
      return { status: 'unavailable', reason: (error as Error).message, sources: [] };
    }
  })();

  progress('routing', 'BRouter hiking-mountain');
  const sets = waypointSets(intent, start, places);
  const tracks = await Promise.allSettled(sets.map((wp, i) => brouter(deps.config, deps.fetch, wp, places.length > 0 ? i : 0, abort)));
  if (abort.aborted) throw new Error('abgebrochen');
  const ok = tracks.flatMap((t) => (t.status === 'fulfilled' ? [t.value] : []));
  if (ok.length === 0) {
    const first = tracks.find((t) => t.status === 'rejected') as PromiseRejectedResult | undefined;
    throw new Error(`Kein Weg im Wegenetz gefunden (${(first?.reason as Error | undefined)?.message ?? 'unbekannt'})`);
  }

  progress('measuring');
  const targets = { lengthKm: intent.lengthKm.value, ascentM: intent.ascentM.value, loop: intent.loop.value };
  const unique = distinct(ok, 3);
  const alternatives: Alternative[] = rankByLength(
    unique.map((t, i) => buildAlternative(`alt-${i + 1}`, '', t.coordinates, places, targets)),
    targets.lengthKm,
  ).map((a, i) => ({ ...a, id: `alt-${i + 1}`, label: `Variante ${String.fromCharCode(65 + i)}` }));
  if (alternatives.length < 3) notes.push(`Nur ${alternatives.length} unterscheidbare Variante(n) im Wegenetz.`);

  progress('evidence');
  const evidence = await evidencePromise;
  return { alternatives, places, start, evidence, notes };
}

export async function plan(deps: PlanningDeps, sentence: string, abort: AbortSignal, progress: Progress): Promise<PlanResult> {
  const notes: string[] = [];
  progress('intent');
  const { intent, source } = await extractIntent(deps, sentence, abort, notes);
  const routed = await planRoutes(deps, intent, abort, progress);
  return { revision: 1, intent, intentSource: source, ...routed, notes: [...notes, ...routed.notes] };
}

/** Re-plans from edited fields (the confirmation form). */
export async function replan(deps: PlanningDeps, intent: Intent, revision: number, abort: AbortSignal, progress: Progress): Promise<PlanResult> {
  const routed = await planRoutes(deps, intent, abort, progress);
  return { revision: revision + 1, intent, intentSource: 'gemini', ...routed };
}

/** Inserts a stop where it adds the least straight-line distance. */
function insertCheapest(start: PlaceRef, places: PlaceRef[], stop: PlaceRef, loop: boolean): PlaceRef[] {
  const seq = [start, ...places, ...(loop ? [start] : [])];
  const d = (a: PlaceRef, b: PlaceRef) => haversineM([a.lon, a.lat], [b.lon, b.lat]);
  let best = places.length;
  let cost = Infinity;
  for (let i = 0; i < seq.length - 1; i++) {
    const extra = d(seq[i]!, stop) + d(stop, seq[i + 1]!) - d(seq[i]!, seq[i + 1]!);
    if (extra < cost) [cost, best] = [extra, i];
  }
  return [...places.slice(0, best), stop, ...places.slice(best)];
}

export async function revise(deps: PlanningDeps, before: PlanResult, action: RevisionAction, abort: AbortSignal, progress: Progress): Promise<PlanResult> {
  let after: PlanResult;
  if (action === 'reverse') {
    after = { ...before, revision: before.revision + 1, alternatives: before.alternatives.map((a) =>
        reverseAlternative(a, before.places, { lengthKm: before.intent.lengthKm.value, ascentM: before.intent.ascentM.value, loop: before.intent.loop.value }),
      ), notes: [] };
  } else if (action === 'shorter') {
    const intent: Intent = { ...before.intent, lengthKm: { value: Math.max(1, Math.round(before.intent.lengthKm.value * 0.7)), source: 'explicit' } };
    after = await replan(deps, intent, before.revision, abort, progress);
    const was = before.alternatives[0]?.measures.distanceKm ?? Infinity;
    const now = after.alternatives[0]?.measures.distanceKm ?? Infinity;
    if (now >= was * 0.95) throw new Error('Keine kürzere Route ohne ein Ziel zu streichen; bisherige Route bleibt.');
  } else {
    const alt = before.alternatives[0];
    const mid = alt?.coordinates[Math.floor(alt.coordinates.length / 2)];
    if (!mid) throw new Error('Keine Route für Einkehr');
    progress('meal', 'Suche Einkehr');
    const meal = await geocode(deps.config, deps.fetch, 'Gasthaus', abort, [mid[0], mid[1]], '&osm_tag=amenity:restaurant', 3);
    if (!meal) throw new Error('Keine Einkehr in der Nähe gefunden');
    const routed = await planRoutes(deps, before.intent, abort, progress, {
      start: before.start,
      places: insertCheapest(before.start, before.places, { ...meal, name: `Einkehr ${meal.name}` }, before.intent.loop.value),
    });
    after = { ...before, revision: before.revision + 1, ...routed, notes: [...routed.notes, 'Einkehr aus OSM; Öffnungszeiten nicht geprüft.'] };
  }
  return { ...after, summary: summarize(before, after, action) };
}

/** Fallback when the zone lookup fails; the planner's region is in the Alps for the demo. */
const FALLBACK_ZONE = 'Europe/Zurich';
const START_HOUR = 8;

/**
 * One alternative as a contract tour: start 08:00 local time on the planned
 * date (tomorrow if that date has passed), in the route's own time zone.
 */
export async function plannedTour(deps: PlanningDeps, result: PlanResult, alternativeId: string, abort: AbortSignal): Promise<Tour> {
  const alternative = result.alternatives.find((alt) => alt.id === alternativeId);
  if (!alternative) throw new Error(`Variante ${alternativeId} nicht im Plan`);
  const first = alternative.coordinates[0];
  if (!first) throw new Error('Variante ohne Geometrie');
  const timeZone = (await timeZoneAt(deps.config, deps.fetch, first[0], first[1], abort)) ?? FALLBACK_ZONE;
  const now = deps.now();
  const tomorrow = addDays(localDate(now, timeZone), 1);
  const planned = result.intent.date.value;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(planned) && planned >= tomorrow ? planned : tomorrow;
  const names = result.places.map((place) => place.name);
  const loop = result.intent.loop.value;
  const via = names.join(', ');
  const title = loop ? `Rundweg ab ${result.start.name}${via ? ` über ${via}` : ''}` : via ? `${result.start.name} → ${via}` : `Tour ab ${result.start.name}`;
  // route-hazards-pois: every planned tour carries terrain hazards and places along the route.
  return enrichTour(tourFromAlternative(alternative, {
    id: `plan-${date}-${randomBytes(4).toString('hex')}`,
    title: `${title} (${alternative.label})`,
    timeZone,
    departureAtMs: zonedToUtc(date, START_HOUR, 0, timeZone),
    generatedAtMs: now,
    start: result.start,
    places: result.places,
    router: { id: 'brouter-hiking-mountain', name: 'BRouter (hiking-mountain)' },
  }), { fetch: deps.fetch, now: deps.now, timeoutMs: deps.config.timeoutMs });
}
