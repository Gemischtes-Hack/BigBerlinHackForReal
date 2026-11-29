import tzLookup from 'tz-lookup';
import {
  addIsoDays,
  alternativeFromItinerary,
  buildAlternative,
  buildItinerary,
  completeIntent,
  distinct,
  haversineM,
  itineraryFromAlternative,
  rankByLength,
  normalizeIntent,
  offset,
  reverseAlternative,
  ruleIntent,
  summarize,
  variantLabel,
  withOverrides,
  type Alternative,
  type Coord,
  type HikerProfile,
  type Intent,
  type Itinerary,
  type ItineraryDraft,
  type OvernightType,
  type PlaceRef,
  type Plan,
  type PlanWarning,
  type RevisionAction,
  type StageDraft,
  type TripOverrides,
} from '@wander/planning';
import { randomBytes } from 'node:crypto';
import type { Tour } from '@wander/contracts';
import { addDays, localDate, zonedToUtc } from '@wander/forecast';
import { tourFromItinerary } from '@wander/planning';
import { RouteCache, runAgent } from './agent.ts';
import { enrichTour } from './enrich.ts';
import { brouter, findLodging, geminiIntent, geocode, tavilySources, timeZoneAt, type Fetch, type Lodging, type PlanningConfig, type SourcePage } from './providers.ts';

export interface PlanningDeps {
  config: PlanningConfig;
  fetch: Fetch;
  now: () => number;
}

export type Progress = (step: string, detail?: string) => void;

export interface PlannerInfo {
  /** "agent": Gemini planned with tools; "regeln": rule-based probe without AI. */
  kind: 'agent' | 'regeln';
  model: string | null;
  geminiCalls: number;
  toolCalls: number;
  routerCalls: number;
  durationMs: number;
  /** Agent only: time in Gemini calls and in the agent loop (model plus tools). */
  geminiMs?: number;
  agentMs?: number;
}

export interface PlanResult extends Plan {
  routeIds?: Record<string, string>;
  sentence?: string;
  profile?: HikerProfile;
  intentSource: 'gemini' | 'regeln';
  notes: string[];
  places: PlaceRef[];
  start: PlaceRef;
  evidence: { status: 'ok' | 'unavailable'; reason?: string; sources: SourcePage[] };
  /** Whole plans over all days; a one-day plan has one-day itineraries with the alternatives' ids. */
  itineraries: Itinerary[];
  warnings: PlanWarning[];
  assumptions: string[];
  planner: PlannerInfo;
}

export interface PlanRequest {
  sentence: string;
  trip?: TripOverrides;
  profile?: HikerProfile;
}

const today = (now: number) => new Date(now).toISOString().slice(0, 10);

export const WORDS_NEEDED = 'Beschreibe die Tour in Worten, z. B. „Tageswanderung ab Zermatt zum Schwarzsee“.';
export const NO_PLACE = 'Die KI-Auswertung ist gerade nicht erreichbar, und im Wunsch ist kein Ort zu erkennen. Nenne einen Ort oder eine Region, z. B. „im Stubaital“ oder „bei Zermatt“.';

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

async function findDestinations(deps: PlanningDeps, names: readonly string[], start: PlaceRef, abort: AbortSignal, notes: string[]): Promise<PlaceRef[]> {
  const places: PlaceRef[] = [];
  for (const name of names) {
    const near: [number, number] = [start.lon, start.lat];
    const stem = name.replace(/(hütte|haus|alm)$/i, '');
    const place =
      (await geocode(deps.config, deps.fetch, name, abort, near).catch(() => undefined)) ??
      (stem !== name ? await geocode(deps.config, deps.fetch, stem, abort, near).catch(() => undefined) : undefined);
    if (place) places.push({ ...place, name });
    else notes.push(`Ziel „${name}“ nicht gefunden; Route ohne dieses Ziel.`);
  }
  return places;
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

type Routed = Pick<PlanResult, 'alternatives' | 'places' | 'start' | 'evidence'> & { notes: string[]; routerCalls: number };

/** The rule-based single-day probe: three directions (or the named stops) on the trail network. */
export async function planRoutes(
  deps: PlanningDeps,
  intent: Intent,
  abort: AbortSignal,
  progress: Progress,
  known?: { start: PlaceRef; places: PlaceRef[] },
): Promise<Routed> {
  const notes: string[] = [];
  progress('geocoding', intent.region.value);
  const start = known?.start ?? (await findStart(deps, intent, abort));
  const places: PlaceRef[] = known ? [...known.places] : await findDestinations(deps, intent.destinations.value, start, abort, notes);

  const evidencePromise = sourcesFor(deps, intent.destinations.value, intent.region.value, abort);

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
  ).map((a, i) => ({ ...a, id: `alt-${i + 1}`, label: variantLabel(i) }));
  if (alternatives.length < 3) notes.push(`Nur ${alternatives.length} unterscheidbare Variante(n) im Wegenetz.`);

  progress('evidence');
  const evidence = await evidencePromise;
  return { alternatives, places, start, evidence, notes, routerCalls: sets.length };
}

async function sourcesFor(deps: PlanningDeps, names: readonly string[], region: string, abort: AbortSignal): Promise<PlanResult['evidence']> {
  if (names.length === 0) return { status: 'ok', sources: [] };
  try {
    const lists = await Promise.all(names.slice(0, 4).map((n) => tavilySources(deps.config, deps.fetch, n, region, abort, deps.now)));
    return { status: 'ok', sources: lists.flat() };
  } catch (error) {
    return { status: 'unavailable', reason: (error as Error).message, sources: [] };
  }
}

/** One-day itineraries for the probe's alternatives (same ids), so the UI always shows itineraries. */
const asItineraries = (routed: Pick<Routed, 'alternatives' | 'start' | 'places'>, intent: Intent) =>
  routed.alternatives.map((alt) => itineraryFromAlternative(alt, intent, routed.start, routed.places));

const LODGING_TO_OVERNIGHT: Record<Lodging['kind'], OvernightType> = {
  alpine_hut: 'hut',
  wilderness_hut: 'hut',
  hotel: 'hotel',
  guest_house: 'hotel',
  hostel: 'hotel',
  camp_site: 'campsite',
};

/**
 * Multi-day plan without AI: one day after the other along a bearing (or a
 * polygon back to the start for a round trip), each night at the nearest
 * hut or inn that OpenStreetMap knows near the day's target.
 */
/** Fill a short list with distinct trail-network alternatives for the same day stops. */
async function fillItineraries(candidates: Itinerary[], routes: RouteCache, intent: Intent, abort: AbortSignal): Promise<Itinerary[]> {
  const distinctMeasured = (options: Itinerary[]) => distinct(options
    .filter((candidate) => candidate.days.length === intent.days.value && candidate.failedDays.length === 0)
    .map((candidate) => ({ candidate, coordinates: candidate.days.flatMap((day) => day.coordinates) })))
    .map(({ candidate }) => candidate);
  let measured = distinctMeasured(candidates);
  const base = measured[0] ?? candidates[0];
  if (!base) throw new Error('Keine vollständige Tour im Wegenetz gefunden.');
  const draft: ItineraryDraft = {
    title: base.title,
    summary: base.summary,
    stages: base.days.map(({ day, startName, endName, waypoints, overnight }) => ({ day, startName, endName, waypoints, overnight })),
  };
  for (let option = 1; option <= 2 && measured.length < 3; option++) {
    const tracks: (Coord[] | Error)[] = [];
    for (const stage of draft.stages) {
      const points: [number, number][] = stage.waypoints.map(({ lon, lat }) => [lon, lat]);
      try {
        tracks.push(await routes.route(points, abort, option));
      } catch (error) {
        abort.throwIfAborted();
        tracks.push(await routes.route(points, abort).catch((failure: Error) => failure));
      }
    }
    measured = distinctMeasured([...measured, buildItinerary('fallback', '', draft, tracks, intent)]);
  }
  if (!measured.length) throw new Error('Keine vollständige Tour im Wegenetz gefunden.');
  return measured.map((candidate, index) => ({
    ...candidate,
    id: `${intent.days.value === 1 ? 'alt' : 'it'}-${index + 1}`,
    label: variantLabel(index),
  }));
}

const shortfall = (count: number) => count < 3 ? [`Nur ${count} unterschiedliche, vollständig vermessene Tour(en) gefunden.`] : [];

async function ruleMultiDay(deps: PlanningDeps, intent: Intent, routes: RouteCache, abort: AbortSignal, progress: Progress): Promise<Routed & { itineraries: Itinerary[] }> {
  const notes: string[] = [];
  progress('geocoding', intent.region.value);
  const start = await findStart(deps, intent, abort);
  const places = await findDestinations(deps, intent.destinations.value, start, abort, notes);
  const evidencePromise = sourcesFor(deps, intent.destinations.value, intent.region.value, abort);
  const days = intent.days.value;
  const loop = intent.loop.value;
  const stepM = (intent.lengthKm.value * 1000) / 1.3;
  const stages: StageDraft[] = [];
  const routed: (Coord[] | Error)[] = [];
  let here: PlaceRef = start;
  for (let d = 0; d < days; d++) {
    const last = d === days - 1;
    let target: PlaceRef;
    let overnight: StageDraft['overnight'] = { type: 'none', name: '' };
    const stop = places[d];
    if (last && loop) target = { ...start };
    else if (stop) target = stop;
    else {
      const [lon, lat] = offset([here.lon, here.lat], stepM, 45 + (loop ? (d * 360) / days : 0));
      target = { name: `Tagesziel ${d + 1}`, lon, lat };
    }
    if (!last) {
      progress('lodging', `Tag ${d + 1}`);
      const lodging = await findLodging(deps.config, deps.fetch, { lat: target.lat, lon: target.lon }, stop ? 1.5 : 5, abort).catch(() => [] as Lodging[]);
      const pick = lodging[0];
      if (pick) {
        target = { name: pick.name, lon: pick.lon, lat: pick.lat };
        overnight = { type: LODGING_TO_OVERNIGHT[pick.kind], name: pick.name, note: 'Aus OpenStreetMap; Öffnung und freie Plätze nicht geprüft.' };
      } else {
        overnight = { type: 'none', name: '', note: 'Keine Unterkunft in OpenStreetMap nahe dem Tagesziel gefunden.' };
        notes.push(`Tag ${d + 1}: keine Unterkunft am Tagesziel gefunden.`);
      }
    }
    progress('routing', `Tag ${d + 1}`);
    let coords: Coord[] | Error;
    try {
      coords = await routes.route([[here.lon, here.lat], [target.lon, target.lat]], abort);
    } catch (error) {
      if (abort.aborted) throw error;
      coords = error as Error;
    }
    stages.push({ day: d + 1, startName: here.name, endName: target.name, waypoints: [here, target], overnight });
    routed.push(coords);
    // The next day starts where this one really ended on the trail network.
    const end = Array.isArray(coords) ? coords[coords.length - 1] : undefined;
    here = end ? { name: target.name, lon: end[0], lat: end[1] } : target;
  }
  progress('measuring');
  const draft: ItineraryDraft = { title: loop ? `${days} Tage rund um ${start.name}` : `${days} Tage ab ${start.name}`, summary: 'Ohne KI geplant: Tagesetappen in eine Richtung, Übernachtung an der nächsten bekannten Unterkunft.', stages };
  const itinerary = buildItinerary('it-1', variantLabel(0), draft, routed, intent);
  progress('evidence');
  const evidence = await evidencePromise;
  const itineraries = await fillItineraries([itinerary], routes, intent, abort);
  return { alternatives: [], places, start, evidence, notes: [...notes, ...shortfall(itineraries.length)], routerCalls: routes.calls, itineraries };
}

interface AgentPlan {
  itineraries: Itinerary[];
  alternatives: Alternative[];
  start: PlaceRef;
  places: PlaceRef[];
  warnings: PlanWarning[];
  assumptions: string[];
  notes: string[];
  evidence: PlanResult['evidence'];
  geminiCalls: number;
  toolCalls: number;
  routerCalls: number;
  geminiMs: number;
  agentMs: number;
}

async function agentPlan(deps: PlanningDeps, sentence: string, intent: Intent, profile: HikerProfile | undefined, abort: AbortSignal, progress: Progress): Promise<AgentPlan> {
  const routes = new RouteCache(deps.config, deps.fetch);
  const result = await runAgent(deps, { sentence, intent, profile }, routes, abort, progress);
  const notes = result.problems.map((p) => `Plan der KI: ${p}`);
  // The app's own measurement: every day of every variant on the trail network, one after the other.
  const candidates: Itinerary[] = [];
  for (const [i, draft] of result.draft.itineraries.entries()) {
    const routed: (Coord[] | Error)[] = [];
    for (const stage of draft.stages) {
      progress('measuring', `${variantLabel(i)} · Tag ${stage.day}: ${stage.startName} → ${stage.endName}`);
      try {
        routed.push(await routes.route(stage.waypoints.map((w) => [w.lon, w.lat]), abort));
      } catch (error) {
        if (abort.aborted) throw error;
        routed.push(error as Error);
      }
    }
    candidates.push(buildItinerary(intent.days.value === 1 ? `alt-${i + 1}` : `it-${i + 1}`, variantLabel(i), draft, routed, intent));
  }
  const itineraries = await fillItineraries(candidates, routes, intent, abort);
  notes.push(...shortfall(itineraries.length));
  const first = itineraries[0]!.days[0]!;
  const start = first.waypoints[0]!;
  const places = intent.days.value === 1 ? first.waypoints.slice(1).filter((w) => haversineM([w.lon, w.lat], [start.lon, start.lat]) > 300) : [];
  progress('evidence');
  const huts = [...new Set(itineraries.flatMap((it) => it.days.filter((d) => d.overnight.type === 'hut' && d.overnight.name).map((d) => d.overnight.name)))];
  const evidence = await sourcesFor(deps, huts.length ? huts : intent.destinations.value, intent.region.value, abort);
  for (const hit of result.webSources) {
    evidence.sources.push({ place: hit.query, title: hit.title, url: hit.url, retrievedAt: new Date(deps.now()).toISOString(), note: 'Quelle gefunden – kein Beleg für Öffnung oder Zugang' });
  }
  return {
    itineraries,
    alternatives: itineraries.map(alternativeFromItinerary).filter((a): a is Alternative => a !== null),
    start,
    places,
    warnings: result.draft.warnings,
    assumptions: result.draft.assumptions,
    notes,
    evidence,
    geminiCalls: result.geminiCalls,
    toolCalls: result.toolCalls,
    routerCalls: routes.calls,
    geminiMs: result.geminiMs,
    agentMs: result.agentMs,
  };
}

/** Plans with the agent when Gemini is configured; otherwise, or when it fails, with rules. */
async function planWith(
  deps: PlanningDeps,
  input: { sentence: string; intent: Intent; profile?: HikerProfile | undefined },
  abort: AbortSignal,
  progress: Progress,
  started: number,
  intentCalls: number,
): Promise<Omit<PlanResult, 'revision' | 'intentSource' | 'intent'>> {
  const notes: string[] = [];
  const { intent } = input;
  if (deps.config.geminiKey) {
    try {
      const a = await agentPlan(deps, input.sentence, intent, input.profile, abort, progress);
      return {
        alternatives: a.alternatives,
        itineraries: a.itineraries,
        start: a.start,
        places: a.places,
        evidence: a.evidence,
        warnings: a.warnings,
        assumptions: a.assumptions,
        notes: [...notes, ...a.notes],
        planner: { kind: 'agent', model: deps.config.geminiModel, geminiCalls: intentCalls + a.geminiCalls, toolCalls: a.toolCalls, routerCalls: a.routerCalls, durationMs: deps.now() - started, geminiMs: a.geminiMs, agentMs: a.agentMs },
      };
    } catch (error) {
      if (abort.aborted) throw error;
      notes.push(`KI-Planung nicht verfügbar (${(error as Error).message.slice(0, 120)}); regelbasiert geplant.`);
    }
  }
  const rules = { kind: 'regeln' as const, model: null, geminiCalls: intentCalls, toolCalls: 0 };
  if (intent.days.value > 1) {
    const routes = new RouteCache(deps.config, deps.fetch);
    const r = await ruleMultiDay(deps, intent, routes, abort, progress);
    return {
      alternatives: [],
      itineraries: r.itineraries,
      start: r.start,
      places: r.places,
      evidence: r.evidence,
      warnings: [],
      assumptions: [],
      notes: [...notes, ...r.notes],
      planner: { ...rules, routerCalls: r.routerCalls, durationMs: deps.now() - started },
    };
  }
  const r = await planRoutes(deps, intent, abort, progress);
  return {
    alternatives: r.alternatives,
    itineraries: asItineraries(r, intent),
    start: r.start,
    places: r.places,
    evidence: r.evidence,
    warnings: [],
    assumptions: [],
    notes: [...notes, ...r.notes],
    planner: { ...rules, routerCalls: r.routerCalls, durationMs: deps.now() - started },
  };
}

export async function plan(deps: PlanningDeps, request: PlanRequest | string, abort: AbortSignal, progress: Progress): Promise<PlanResult> {
  const { sentence, trip, profile } = typeof request === 'string' ? { sentence: request, trip: undefined, profile: undefined } : request;
  if (!/\p{L}{2}/u.test(sentence)) throw new Error(WORDS_NEEDED);
  const started = deps.now();
  const notes: string[] = [];
  progress('intent');
  const extracted = await extractIntent(deps, sentence, abort, notes);
  const explicitDays = ruleIntent(sentence, today(started)).days;
  const intent = withOverrides(extracted.intent, { ...(explicitDays != null ? { days: explicitDays } : {}), ...trip });
  // Without Gemini only a place after "am", "im", "in", "bei" or "um" is read; a default region would plan somewhere else entirely.
  if (extracted.source === 'regeln' && intent.region.source === 'angenommen' && intent.destinations.value.length === 0) {
    throw new Error(NO_PLACE);
  }
  const planned = await planWith(deps, { sentence, intent, profile }, abort, progress, started, extracted.source === 'gemini' ? 1 : 0);
  return {
    revision: 1,
    sentence,
    ...(profile ? { profile } : {}),
    intent,
    intentSource: extracted.source,
    ...planned,
    notes: [...notes, ...planned.notes],
  };
}

/** Re-plans from edited fields (the confirmation form). */
export async function replan(
  deps: PlanningDeps,
  intentIn: Intent,
  revision: number,
  abort: AbortSignal,
  progress: Progress,
  context: { sentence?: string | undefined; profile?: HikerProfile | undefined } = {},
): Promise<PlanResult> {
  const intent = completeIntent(intentIn, today(deps.now()));
  const sentence = context.sentence ?? `Wanderung ${intent.region.value}`;
  const planned = await planWith(deps, { sentence, intent, profile: context.profile }, abort, progress, deps.now(), 0);
  return { revision: revision + 1, sentence, ...(context.profile ? { profile: context.profile } : {}), intent, intentSource: 'gemini', ...planned };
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

/** Revisions work on one-day plans; a multi-day plan is changed by planning again. */
export async function revise(deps: PlanningDeps, beforeIn: PlanResult, action: RevisionAction, abort: AbortSignal, progress: Progress): Promise<PlanResult> {
  const before: PlanResult = { ...beforeIn, intent: completeIntent(beforeIn.intent, today(deps.now())) };
  if (before.intent.days.value > 1) throw new Error('Änderungen wie „Kürzer“ gibt es nur für Tagestouren; bitte mit geänderten Angaben neu planen.');
  const started = deps.now();
  const rules = (routerCalls: number): PlannerInfo => ({ kind: 'regeln', model: null, geminiCalls: 0, toolCalls: 0, routerCalls, durationMs: deps.now() - started });
  let after: PlanResult;
  if (action === 'reverse') {
    const alternatives = before.alternatives.map((a) =>
      reverseAlternative(a, before.places, { lengthKm: before.intent.lengthKm.value, ascentM: before.intent.ascentM.value, loop: before.intent.loop.value }),
    );
    const reversedStart = before.places.length > 0 && !before.intent.loop.value ? before.places[before.places.length - 1]! : before.start;
    const reversedPlaces = before.places.length > 0 && !before.intent.loop.value ? [...before.places.slice(0, -1).reverse(), before.start] : [...before.places].reverse();
    after = {
      ...before,
      revision: before.revision + 1,
      alternatives,
      itineraries: alternatives.map((alt) => itineraryFromAlternative(alt, before.intent, reversedStart, reversedPlaces)),
      notes: [],
      planner: rules(0),
    };
  } else if (action === 'shorter') {
    const intent: Intent = { ...before.intent, lengthKm: { value: Math.max(1, Math.round(before.intent.lengthKm.value * 0.7)), source: 'explicit' } };
    after = await replan(deps, intent, before.revision, abort, progress, { sentence: before.sentence, profile: before.profile });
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
    after = {
      ...before,
      revision: before.revision + 1,
      alternatives: routed.alternatives,
      itineraries: asItineraries(routed, before.intent),
      places: routed.places,
      start: routed.start,
      evidence: routed.evidence,
      notes: [...routed.notes, 'Einkehr aus OSM; Öffnungszeiten nicht geprüft.'],
      planner: rules(routed.routerCalls),
    };
  }
  return { ...after, summary: summarize(before, after, action) };
}

/** Fallback when the zone lookup fails; the planner's region is in the Alps for the demo. */
const START_HOUR = 8;

/** The plan's itineraries; older clients send only alternatives. */
function itinerariesOf(result: PlanResult, intent: Intent): Itinerary[] {
  if (Array.isArray(result.itineraries) && result.itineraries.length > 0) return result.itineraries;
  return (result.alternatives ?? []).map((alt) => itineraryFromAlternative(alt, intent, result.start, result.places ?? []));
}

/**
 * One itinerary as a contract tour with one stage per day: each day starts
 * 08:00 local time, day 1 on the planned date (tomorrow if that date has
 * passed), in the route's own time zone.
 */
export async function plannedTour(deps: PlanningDeps, result: PlanResult, itineraryId: string, abort: AbortSignal, routeId?: string): Promise<Tour> {
  const intent = completeIntent(result.intent, today(deps.now()));
  const itinerary = itinerariesOf(result, intent).find((it) => it.id === itineraryId);
  if (!itinerary) throw new Error(`Variante ${itineraryId} nicht im Plan`);
  const first = itinerary.days[0]?.coordinates[0];
  if (!first) throw new Error('Variante ohne Geometrie');
  const timeZone = routeId
    ? tzLookup(first[1], first[0])
    : (await timeZoneAt(deps.config, deps.fetch, first[0], first[1], abort)) ?? tzLookup(first[1], first[0]);
  const now = deps.now();
  const tomorrow = addDays(localDate(now, timeZone), 1);
  const planned = intent.date.value;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(planned) && (routeId || planned >= tomorrow) ? planned : tomorrow;
  const departuresMs = itinerary.days.map((_, i) => zonedToUtc(addIsoDays(date, i), START_HOUR, 0, timeZone));
  const tour = tourFromItinerary(itinerary, {
    id: routeId ?? `plan-${date}-${randomBytes(4).toString('hex')}`,
    title: `${itinerary.title} (${itinerary.label})`,
    timeZone,
    departuresMs,
    generatedAtMs: now,
    router: { id: 'brouter-hiking-mountain', name: 'BRouter (hiking-mountain)' },
  });
  const winter = /winter|schnee|schi(?:tour|wandern)|skitour|snow/iu.test(result.sentence ?? '');
  const plannedTour = winter ? { ...tour, winter: true } : tour;
  return routeId ? plannedTour : enrichTour(plannedTour, { fetch: deps.fetch, now: deps.now, timeoutMs: deps.config.timeoutMs });
}
