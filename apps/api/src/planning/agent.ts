import { dayStats, hhmm, validateDraft, type Coord, type HikerProfile, type Intent, type PlanDraft } from '@wander/planning';
import { haversineM } from '@wander/planning';
import {
  brouter,
  findLodging,
  findLongTrails,
  geminiTurn,
  searchPlaces,
  tavilySearch,
  type Fetch,
  type FunctionDeclaration,
  type GeminiContent,
  type GeminiPart,
  type PlanningConfig,
} from './providers.ts';

export type Progress = (step: string, detail?: string) => void;

/**
 * Routed geometry per waypoint sequence, shared by the agent's checks and the
 * app's own measurement of the submitted plan in one planning run, so an
 * identical stage is not sent to the public router twice.
 */
export class RouteCache {
  #routes = new Map<string, Promise<Coord[]>>();
  calls = 0;
  private readonly cfg: PlanningConfig;
  private readonly f: Fetch;
  constructor(cfg: PlanningConfig, f: Fetch) {
    this.cfg = cfg;
    this.f = f;
  }
  static key(points: readonly [number, number][]): string {
    return points.map(([lon, lat]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join('|');
  }
  route(points: [number, number][], abort: AbortSignal, alternative = 0): Promise<Coord[]> {
    const key = `${alternative}:${RouteCache.key(points)}`;
    let hit = this.#routes.get(key);
    if (!hit) {
      this.calls += 1;
      hit = brouter(this.cfg, this.f, points, alternative, abort).then((track) => {
        if (track.coordinates.length < 2) throw new Error('Keine Route gefunden');
        return track.coordinates;
      });
      // A failure is not cached: a later attempt may succeed.
      hit.catch(() => this.#routes.delete(key));
      this.#routes.set(key, hit);
    }
    return hit;
  }
}

const num = { type: 'number' };
const str = { type: 'string' };
const latLon = { type: 'object', properties: { lat: num, lon: num }, required: ['lat', 'lon'] };

const TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_place',
    description:
      'Searches places, peaks, lakes, huts, stations or regions in OpenStreetMap and returns coordinates. With near, nearby hits are preferred and returned with their distance; this helps with common names.',
    parameters: { type: 'object', properties: { query: str, near: latLon }, required: ['query'] },
  },
  {
    name: 'find_huts',
    description:
      'Lists places to stay overnight (alpine_hut = staffed hut, wilderness_hut = unstaffed/bivouac, hotel, guest_house, hostel, camp_site) around a point with coordinates, elevation and distance. Says nothing about opening or free places.',
    parameters: {
      type: 'object',
      properties: {
        lat: num,
        lon: num,
        radiusKm: { type: 'number', description: 'Radius in km, 0.5 to 15, default 5' },
        kinds: { type: 'array', items: { type: 'string', enum: ['alpine_hut', 'wilderness_hut', 'hotel', 'guest_house', 'hostel', 'camp_site'] } },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'find_long_trails',
    description:
      'Lists named, marked long-distance and multi-stage trails (international, national, regional) in a map area (at most about 1° wide). Returns names, sometimes length and end points, no coordinates; then find the stage places with search_place.',
    parameters: { type: 'object', properties: { south: num, west: num, north: num, east: num }, required: ['south', 'west', 'north', 'east'] },
  },
  {
    name: 'route_stage',
    description:
      'Computes a hiking route on the real path network (BRouter, profile hiking-mountain) through the points in walking order and returns distance, ascent and descent, pure walking time by rule of thumb, and the lowest and highest point. Fails if a point is not on a path.',
    parameters: {
      type: 'object',
      properties: { label: { type: 'string', description: 'Short stage name, e.g. "Day 1: Neustift → Starkenburger Hütte"' }, points: { type: 'array', items: latLon } },
      required: ['label', 'points'],
    },
  },
  {
    name: 'search_web',
    description:
      'Web search (Tavily) for things OpenStreetMap does not know: hut opening times and season, closures, stage suggestions. Use sparingly (at most 3 times). Pages found are hints, not proof.',
    parameters: { type: 'object', properties: { query: str }, required: ['query'] },
  },
  {
    name: 'submit_plan',
    description: 'Hands the finished plan, checked with route_stage, to the app. Call exactly once.',
    parameters: {
      type: 'object',
      properties: {
        itineraries: {
          type: 'array',
          description: '1 to 3 variants; each variant is a complete plan over all days.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short name, e.g. "Stubai High Trail North"' },
              summary: { type: 'string', description: '1 to 3 sentences in English: character and why it fits the request' },
              stages: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    day: { type: 'integer' },
                    startName: str,
                    endName: str,
                    waypoints: {
                      type: 'array',
                      description: 'Start, intermediate points and finish in walking order, exactly as checked with route_stage',
                      items: { type: 'object', properties: { name: str, lat: num, lon: num }, required: ['name', 'lat', 'lon'] },
                    },
                    overnight: {
                      type: 'object',
                      properties: {
                        type: { type: 'string', enum: ['hut', 'campsite', 'hotel', 'wild', 'none'] },
                        name: str,
                        note: { type: 'string', description: 'e.g. season, booking, winter room, legal situation' },
                      },
                      required: ['type', 'name'],
                    },
                    notes: { type: 'string', description: 'Character, key passages, water, bail-out options' },
                  },
                  required: ['day', 'startName', 'endName', 'waypoints', 'overnight'],
                },
              },
            },
            required: ['title', 'summary', 'stages'],
          },
        },
        warnings: {
          type: 'array',
          items: {
            type: 'object',
            properties: { severity: { type: 'string', enum: ['info', 'caution', 'danger'] }, title: str, text: str },
            required: ['severity', 'title', 'text'],
          },
        },
        assumptions: { type: 'array', items: str, description: 'What was assumed because it was not in the request' },
      },
      required: ['itineraries', 'warnings', 'assumptions'],
    },
  },
];

export const SYSTEM_PROMPT = `You plan hikes and multi-day hut and trekking tours for the planning app Wander. Users describe what they want in one sentence; the app also gives you the fields it read from it (days, group, date, region …). You deliver a checked plan with stages and overnight stays.

How you work:
- Routes come from real data, not from memory. Find places with search_place (with near once you know the region), overnight stays with find_huts, and check every stage with route_stage. Only keep stages whose measured distance, ascent and walking time fit the request and the group. If a stage does not fit, move the start, finish or overnight stay and measure again.
- At the end the app measures every stage again itself; numbers from your text are never shown. The waypoints in the plan must therefore be exactly the ones checked with route_stage, and day N starts where day N−1 ends (except for an explicitly stated transfer).
- Plan exactly the requested number of days. With several days, every day except the last ends at an overnight stay (overnight); the last day has overnight.type "none". A day hike has one stage with overnight.type "none".
- Marked long-distance and multi-stage trails (find_long_trails) and well-known hut crossings are often the best basis. Your own connections are fine if route_stage confirms them.
- Deliver two variants if the region allows (for example classic and easier, or two different hut circuits), otherwise one. At most three.
- Work in few steps (target: 6 to 10). In each step, call all the tools you currently need at once: e.g. search all places and huts of a tour in one step, then check all stages of a variant with route_stage in one step. Single calls per step cost the user waiting time.

Safety and honesty come before a beautiful tour:
- Profile and group decide how demanding it may be. Without details: averagely fit adults, 4 to 6 hours walking and up to about 1000 m ascent per day, no exposed or protected (via ferrata) paths. With children at most about 3 to 4 hours, no exposed paths. Never push anyone beyond their profile, but do not plan a tame valley route for experienced hikers if the region offers more.
- Mind the season of the date: many huts in the Alps are only staffed from about mid-June to the end of September; in winter there are often only winter rooms, snow and avalanche danger. Say so clearly in the warnings and then plan cautiously (lower, shorter, lodging in the valley) instead of proposing a summer tour.
- Rules for sleeping outdoors differ by country, protected area and altitude. Describe the legal situation as you know it, mark uncertainty and warn that it must be checked locally. Do not plan nights in national parks or areas with a known ban.
- Invent nothing. Hut opening, free places, water sources and closures cannot be checked reliably: write them as open points in the warnings. For larger groups, point out that booking is needed.
- Write assumptions into assumptions instead of asking questions back. If something is missing that changes the plan fundamentally, take the more cautious option and say so.

Write all texts in English, short and concrete; keep place and hut names as they are. When the plan is finished and checked, call submit_plan exactly once; that is the only form in which the app can read your result.`;

function describeProfile(profile: HikerProfile | undefined): string {
  if (!profile) return 'no profile saved';
  const parts = [
    profile.experience ? `Experience: ${String(profile.experience).slice(0, 80)}` : '',
    profile.fitness ? `Fitness: ${String(profile.fitness).slice(0, 80)}` : '',
    profile.surefooted === undefined ? '' : `Sure-footed: ${profile.surefooted ? 'yes' : 'no'}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'no profile saved';
}

export function describeRequest(sentence: string, intent: Intent, profile: HikerProfile | undefined, today: string): string {
  const said = (k: keyof Intent) => (intent[k].source === 'explicit' ? 'stated' : 'assumed');
  const lines = [
    `Today is ${today}.`,
    `Request: """${sentence.slice(0, 500)}"""`,
    '',
    'Fields read (assumed = not stated, default value):',
    `- Region/Start: ${intent.region.value} (${said('region')})`,
    `- Start date: ${intent.date.value} (${said('date')})`,
    `- Days: ${intent.days.value} (${said('days')})`,
    `- Group: ${intent.groupSize.value} person(s) (${said('groupSize')}), children: ${intent.children.value ? 'yes' : 'no'} (${said('children')})`,
    `- Length per day: ${intent.lengthKm.source === 'explicit' ? `${intent.lengthKm.value} km` : 'open, by group and terrain'}`,
    `- Ascent per day: ${intent.ascentM.source === 'explicit' ? `${intent.ascentM.value} m` : 'open, by group and terrain'}`,
    `- Loop: ${intent.loop.source === 'explicit' ? (intent.loop.value ? 'yes' : 'no, point to point') : 'open'}`,
    `- Travel: ${intent.transport.value === 'oepnv' ? 'public transport' : intent.transport.value === 'auto' ? 'car' : 'any'}`,
    `- Dog: ${intent.dog.value ? 'yes' : 'no'}`,
    `- Destinations: ${intent.destinations.value.length ? intent.destinations.value.join(', ') : 'none stated'}`,
    `- Profile: ${describeProfile(profile)}`,
    '',
    `Plan exactly ${intent.days.value} day(s). Answer in English.`,
  ];
  return lines.join('\n');
}

export interface AgentResult {
  draft: PlanDraft;
  problems: string[];
  geminiCalls: number;
  toolCalls: number;
  /** Time spent waiting for Gemini, and for the whole agent loop (model plus tools). */
  geminiMs: number;
  agentMs: number;
  webSources: { title: string; url: string; query: string }[];
}

const asNumber = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

function points(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p): [number, number][] => {
    const r = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
    const lat = asNumber(r['lat']);
    const lon = asNumber(r['lon']);
    return lat === undefined || lon === undefined ? [] : [[lon, lat]];
  });
}

/**
 * The planning agent: Gemini with function calling over Photon, Overpass,
 * BRouter and Tavily, until it calls submit_plan or the step limit is reached.
 */
export async function runAgent(
  deps: { config: PlanningConfig; fetch: Fetch; now: () => number },
  input: { sentence: string; intent: Intent; profile?: HikerProfile | undefined },
  routes: RouteCache,
  outer: AbortSignal,
  progress: Progress,
): Promise<AgentResult> {
  const cfg = deps.config;
  // Hard stop well inside the hosting's request timeout, so the rules can still answer in the same stream.
  const abort = AbortSignal.any([outer, AbortSignal.timeout(cfg.agentDeadlineMs)]);
  const today = new Date(deps.now()).toISOString().slice(0, 10);
  const contents: GeminiContent[] = [{ role: 'user', parts: [{ text: describeRequest(input.sentence, input.intent, input.profile, today) }] }];
  const wanted = input.intent.days.value;
  let geminiCalls = 0;
  let toolCalls = 0;
  let nudges = 0;
  let corrected = false;
  let unusable = false;
  let accepted: { draft: PlanDraft; problems: string[] } | null = null;
  const webSources: AgentResult['webSources'] = [];
  const maxSteps = Math.max(4, cfg.agentMaxSteps);
  const started = deps.now();
  let warned = false;
  let geminiMs = 0;

  const run = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    toolCalls += 1;
    switch (name) {
      case 'search_place': {
        const query = String(args['query'] ?? '').slice(0, 120);
        const near = points([args['near']])[0];
        progress('agent', `Searching place: ${query}`);
        return { results: await searchPlaces(cfg, deps.fetch, query, abort, near) };
      }
      case 'find_huts': {
        const lat = asNumber(args['lat']);
        const lon = asNumber(args['lon']);
        if (lat === undefined || lon === undefined) return { error: 'lat and lon missing' };
        progress('agent', 'Searching huts and lodging');
        const kinds = Array.isArray(args['kinds']) ? args['kinds'].map(String) : undefined;
        return { results: await findLodging(cfg, deps.fetch, { lat, lon }, asNumber(args['radiusKm']) ?? 5, abort, kinds) };
      }
      case 'find_long_trails': {
        const [south, west, north, east] = ['south', 'west', 'north', 'east'].map((k) => asNumber(args[k]));
        if (south === undefined || west === undefined || north === undefined || east === undefined) return { error: 'Map area incomplete' };
        progress('agent', 'Searching marked long-distance trails');
        return { results: await findLongTrails(cfg, deps.fetch, { south, west, north, east }, abort) };
      }
      case 'route_stage': {
        const pts = points(args['points']);
        const label = String(args['label'] ?? 'Stage').slice(0, 120);
        if (pts.length < 2) return { error: 'At least two points with lat and lon needed' };
        if (pts.length > 12) return { error: 'At most 12 points per stage' };
        progress('agent', `Checking route: ${label}`);
        const coords = await routes.route(pts, abort);
        const stats = dayStats(coords);
        const first = coords[0]!;
        const last = coords[coords.length - 1]!;
        const offStart = haversineM(pts[0]!, [first[0], first[1]]);
        const offEnd = haversineM(pts[pts.length - 1]!, [last[0], last[1]]);
        return {
          km: stats.distanceKm,
          ascentM: stats.ascentM,
          descentM: stats.descentM,
          walkingTime: hhmm(stats.durationMin),
          walkingHours: Math.round((stats.durationMin / 60) * 10) / 10,
          minElevationM: stats.minElevationM,
          maxElevationM: stats.maxElevationM,
          ...(offStart > 200 ? { note: `Start is ${Math.round(offStart)} m from the nearest path` } : {}),
          ...(offEnd > 200 ? { noteEnd: `Finish is ${Math.round(offEnd)} m from the nearest path` } : {}),
        };
      }
      case 'search_web': {
        const query = String(args['query'] ?? '').slice(0, 200);
        progress('agent', `Web search: ${query}`);
        const hits = await tavilySearch(cfg, deps.fetch, query, abort);
        for (const hit of hits.slice(0, 2)) webSources.push({ title: hit.title, url: hit.url, query });
        return { results: hits, note: 'Pages found are hints, not proof of opening or access.' };
      }
      case 'submit_plan': {
        let checked: ReturnType<typeof validateDraft>;
        try {
          checked = validateDraft(args, wanted);
        } catch (error) {
          unusable = corrected;
          corrected = true;
          progress('agent', 'Correcting the number of stages');
          return { accepted: false, problems: [(error as Error).message], hint: `Each variant needs exactly ${wanted} days.` };
        }
        if (checked.problems.length > 0 && !corrected) {
          corrected = true;
          progress('agent', 'Correcting the plan');
          return { accepted: false, problems: checked.problems, hint: `Please correct and call submit_plan again (exactly ${wanted} days per variant, at least two waypoints with lat/lon per stage).` };
        }
        accepted = checked;
        progress('agent', 'Plan ready, re-measuring all stages');
        return { accepted: true };
      }
      default:
        return { error: `Unknown tool ${name}` };
    }
  };

  for (let step = 0; step < maxSteps && !accepted && !unusable; step++) {
    if (abort.aborted) throw new Error('aborted');
    if (step === 0) progress('agent', 'AI is planning the tour');
    const turnStarted = deps.now();
    const { content } = await geminiTurn(cfg, deps.fetch, { system: SYSTEM_PROMPT, contents, tools: TOOLS }, abort);
    geminiMs += deps.now() - turnStarted;
    geminiCalls += 1;
    contents.push(content);
    const calls = content.parts.filter((part): part is GeminiPart & { functionCall: NonNullable<GeminiPart['functionCall']> } => part.functionCall !== undefined);
    if (calls.length === 0) {
      if (nudges >= 2) break;
      nudges += 1;
      contents.push({ role: 'user', parts: [{ text: 'Please check the stages with route_stage and hand over the plan with submit_plan. No questions back; assumptions go in assumptions.' }] });
      continue;
    }
    // Lookups of one turn run in parallel; routing stays one request at a time (public fair-use router).
    let routeChain: Promise<unknown> = Promise.resolve();
    const answer = async (call: (typeof calls)[number]): Promise<GeminiPart> => {
      const { name, args = {}, id } = call.functionCall;
      let response: Record<string, unknown>;
      try {
        if (name === 'route_stage') {
          const mine = routeChain.then(() => run(name, args));
          routeChain = mine.catch(() => undefined);
          response = await mine;
        } else {
          response = await run(name, args);
        }
      } catch (error) {
        if (abort.aborted) throw error;
        response = { error: (error as Error).message.slice(0, 200) };
      }
      return { functionResponse: { name, ...(id ? { id } : {}), response } };
    };
    const submits = calls.filter((call) => call.functionCall.name === 'submit_plan');
    const responses: GeminiPart[] = await Promise.all(calls.filter((call) => call.functionCall.name !== 'submit_plan').map(answer));
    for (const call of submits) responses.push(await answer(call));
    if (accepted) break;
    const left = maxSteps - step - 1;
    const elapsed = deps.now() - started;
    if (elapsed > cfg.agentBudgetMs || left === 1) responses.push({ text: 'Time is up: call submit_plan now with the best checked state.' });
    else if (!warned && (elapsed > cfg.agentBudgetMs * 0.65 || left <= 4)) {
      warned = true;
      responses.push({ text: 'Please wrap up now: check missing stages together in one step, then submit_plan.' });
    }
    contents.push({ role: 'user', parts: responses });
  }
  const done = accepted as { draft: PlanDraft; problems: string[] } | null;
  if (!done) throw new Error(`AI handed over no plan after ${geminiCalls} steps`);
  return { draft: done.draft, problems: done.problems, geminiCalls, toolCalls, webSources, geminiMs, agentMs: deps.now() - started };
}
