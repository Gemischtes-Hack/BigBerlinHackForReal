import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  GEAR_CATEGORIES,
  MEAL_SLOTS,
  ITEM_ORIGINS,
  SHOPS,
  TIERS,
  balance,
  baseGearNeeds,
  describeProfile,
  describeTrip,
  estimateEnergy,
  matchOwned,
  missingForEnergy,
  parseTrip,
  parseSupplyComment,
  PRICE_DOMAINS,
  priceAppears,
  priceFromResults,
  sanitizeGear,
  sanitizeProfile,
  shoppingTotals,
  toResearch,
  validateMealPlan,
  validatePicks,
  type GearCategory,
  type GearLine,
  type GearNeed,
  type GearResearch,
  type GearResult,
  type MealsResult,
  type Profile,
  type RunCost,
  type SearchResult,
  type TierPick,
  type TripSummary,
} from '@wander/supplies';
import type { Fetch, PlanningConfig } from '../planning/providers.ts';
import { S, geminiJson, sourcesBlock, tavilySearch, type Usage } from './providers.ts';
import { isRouteId, type TourStore } from '../persistence/tours.ts';
import type { ProfileStore } from './store.ts';

export interface SuppliesDeps {
  config: PlanningConfig;
  fetch: Fetch;
  store: ProfileStore;
  tours?: TourStore;
  now: () => number;
  /** Missing items researched per run (cost cap). */
  maxResearch?: number;
}

const HOUR = 60 * 60_000;
const newId = () => randomBytes(6).toString('base64url');

type Progress = (step: string, detail?: string) => void;

/** NDJSON like the planning routes: progress lines, then one result or error. Closing the connection aborts provider calls. */
async function stream<T>(reply: FastifyReply, run: (abort: AbortSignal, progress: Progress) => Promise<T>) {
  const controller = new AbortController();
  reply.raw.on('close', () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const write = (line: unknown) => reply.raw.write(`${JSON.stringify(line)}\n`);
  try {
    const result = await run(controller.signal, (step, detail) => write({ type: 'progress', step, ...(detail ? { detail } : {}) }));
    write({ type: 'result', result });
  } catch (error) {
    write({ type: 'error', message: controller.signal.aborted ? 'cancelled' : (error as Error).message });
  }
  reply.raw.end();
}

class Meter {
  private readonly started: number;
  private readonly now: () => number;
  readonly cost: RunCost = { geminiCalls: 0, inputTokens: 0, outputTokens: 0, tavilySearches: 0, cachedSearches: 0, ms: 0 };
  constructor(now: () => number) {
    this.now = now;
    this.started = now();
  }
  gemini(usage: Usage) {
    this.cost.geminiCalls += 1;
    this.cost.inputTokens += usage.inputTokens;
    this.cost.outputTokens += usage.outputTokens;
  }
  done(): RunCost {
    return { ...this.cost, ms: this.now() - this.started };
  }
}

/** Search results and researched tiers, kept for an hour per process. */
class Cache<T> {
  private readonly entries = new Map<string, { at: number; value: T }>();
  private readonly now: () => number;
  constructor(now: () => number) {
    this.now = now;
  }
  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at > HOUR) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }
  set(key: string, value: T) {
    this.entries.set(key, { at: this.now(), value });
    if (this.entries.size > 500) this.entries.delete(this.entries.keys().next().value as string);
  }
}

const GEAR_SYSTEM = `You are an experienced mountain guide putting together the gear for a hike. Answer briefly, in English, as JSON following the schema. Take a change request into account for sensible extra items and clear matches. The base kit stays. Search queries contain only product details, no personal data.`;

const TIER_SYSTEM = `You recommend outdoor products based solely on the search results provided.
Rules that are never broken:
- Only name products whose brand and model name appear verbatim in an excerpt. Add nothing from your own knowledge.
- sourceUrl is exactly one of the given URLs, namely the one whose excerpt contains the product.
- priceEur only when exactly this euro price for this product is in the same excerpt; otherwise null. No estimates, no conversion.
- One product per price tier: Budget (cheap, solid), Mittelklasse (best value for money), Premium (lighter or tougher, more expensive). Better to leave a tier out than to invent something.
- Prefer German shops and test sites, prices in euros.
- why: one short sentence in English on why the product suits this tour.`;

const MEAL_SYSTEM = `You plan the food for a hike or trek. You get the stages, the calculated energy need per person and day, the profile and search results for current products.

The plan:
- Each day has the meals Frühstück (breakfast), Unterwegs (on the trail), Mittag (lunch), Abend (dinner), each with two to four items; kcal and carbohydrates (carbsG) per item with realistic nutrition values. Repeat proven meals, it keeps shopping simple.
- Hit the stated need on every day within about 10 %. The app adds up your kcal itself and shows them next to the need, so count honestly.
- Amounts in days are per person; amounts in shopping are for the whole group and the whole tour.
- Overnight in a hut or hotel: dinner on the arrival day and breakfast the next morning are served there (origin "unterkunft", realistically estimated kcal, e.g. half board); they do not go on the shopping list. Say so in the day note.
- Last day without an overnight stay: dinner takes place after the tour at home or in the valley (origin "unterwegs kaufen"); it is neither packed nor bought. Breakfast on the first day is eaten before the start (origin "mitnehmen").
- Carried food is calorie-dense (guideline at least 400 kcal per 100 g). Hot meals from your own supplies only with a tent night (stove).
- On the trail: with more than two hours of effort, 30–60 g carbohydrates per hour. Gels only for long, steep climbs or as a reserve; say honestly when they are not needed.
- Diet and allergies from the profile are binding. Take a change request into account only within these rules. Keep fitting parts of an earlier plan.
- Adapt to fitness and the effort of each day.

Shopping in Germany before departure:
- shop: dm (bars, nuts, dried fruit, electrolytes), Decathlon (gels, bars, sports drink powder, trekking food), Supermarkt (staples), Outdoor-Fachhandel (freeze-dried meals, gas) or Unterwegs nachkaufen (buy on the way).
- example (a concrete product) and sourceUrl only when the product appears in one of the search results; sourceUrl is then exactly its URL. Otherwise leave both empty.
- priceEur: the price from the search result if it is stated there; otherwise a rough estimate.
- weightG: weight of the item in grams.
- notes: open points and uncertainties (e.g. whether shops on the way are open, prices partly estimated).

All texts in English, short and concrete. Keep enum values (slot, origin, shop) exactly as given in the schema.`;

const gearSchema = S.obj({
  extra: S.arr(
    S.obj({
      id: S.str('x1, x2, …'),
      name: S.str(),
      category: S.str(undefined, GEAR_CATEGORIES),
      why: S.str('one short sentence'),
      optional: S.bool(),
      query: S.str('German web search for current products with year, e.g. "beste leichte Daunenjacke 2026 Test Preis"'),
    }),
    'at most 5 extra, tour-specific items',
  ),
  matches: S.arr(S.obj({ needId: S.str(), ownedId: S.str() }), 'own gear that covers a need'),
});

const tierSchema = S.obj({
  tiers: S.arr(
    S.obj({
      tier: S.str(undefined, TIERS),
      product: S.str('model name without brand'),
      brand: S.str(),
      priceEur: S.num('price in EUR from the excerpt, else null', true),
      sourceUrl: S.str(),
      why: S.str(),
    }),
  ),
});

const itemSchema = S.obj({ name: S.str(), amount: S.str('per person'), kcal: S.num(), carbsG: S.num(), origin: S.str(undefined, ITEM_ORIGINS) });
const mealSchema = S.obj({
  strategy: S.str('2–3 sentences on the idea behind the plan'),
  days: S.arr(S.obj({ day: S.num(), meals: S.arr(S.obj({ slot: S.str(undefined, MEAL_SLOTS), items: S.arr(itemSchema) })), note: S.str('note for the day or empty') })),
  shopping: S.arr(
    S.obj(
      {
        product: S.str('kind of product'),
        example: S.str('concrete product from a search result or empty'),
        quantity: S.str('for the whole group and tour'),
        shop: S.str(undefined, SHOPS),
        weightG: S.num(),
        priceEur: S.num(),
        sourceUrl: S.str('URL from the search results or empty'),
      },
      ['example', 'sourceUrl'],
    ),
  ),
  fuel: S.arr(S.obj({ product: S.str(), shop: S.str(), when: S.str(), why: S.str(), sourceUrl: S.str() }, ['sourceUrl']), 'snacks, bars, gels'),
  notes: S.arr(S.str()),
});

export function registerSuppliesRoutes(app: FastifyInstance, deps: SuppliesDeps): void {
  const { config, store, now } = deps;
  const maxResearch = deps.maxResearch ?? 8;
  const searches = new Cache<SearchResult[]>(now);
  const tiers = new Cache<GearResearch>(now);
  const inflight = new Map<string, Promise<SearchResult[]>>();

  const accountOf = (request: FastifyRequest) => request.account ?? null;
  const unauthenticated = (reply: FastifyReply) =>
    reply.code(401).header('cache-control', 'no-store').send({ error: 'unauthenticated', message: 'Please sign in.', login: '/api/auth/login' });

  async function search(query: string, meter: Meter, abort: AbortSignal): Promise<SearchResult[]> {
    const key = query.toLowerCase().trim();
    const cached = searches.get(key);
    if (cached) {
      meter.cost.cachedSearches += 1;
      return cached;
    }
    meter.cost.tavilySearches += 1;
    const results = await tavilySearch(config, deps.fetch, query, abort);
    searches.set(key, results);
    return results;
  }

  /**
   * Test sites rarely name prices: for each pick without one, ask German shops
   * and price comparisons (cheap basic search). A price is kept only when it
   * is written next to the product on the returned page, which is then cited.
   */
  async function withPrices(picks: TierPick[], meter: Meter, abort: AbortSignal): Promise<TierPick[]> {
    return Promise.all(
      picks.map(async (pick) => {
        if (pick.priceEur !== null) return pick;
        const query = `${pick.brand} ${pick.product} Preis`.trim();
        const key = `preis:${query.toLowerCase()}`;
        try {
          let results = searches.get(key);
          if (results) meter.cost.cachedSearches += 1;
          else {
            // Items researched in parallel often ask for the same product: one search serves all.
            let pending = inflight.get(key);
            if (pending) meter.cost.cachedSearches += 1;
            else {
              meter.cost.tavilySearches += 1;
              pending = tavilySearch(config, deps.fetch, query, abort, 5, { domains: PRICE_DOMAINS, depth: 'basic' }).finally(() => inflight.delete(key));
              inflight.set(key, pending);
            }
            results = await pending;
            searches.set(key, results);
          }
          const found = priceFromResults(pick.product, pick.brand, results);
          return found ? { ...pick, priceEur: found.priceEur, priceUrl: found.url, priceTitle: found.title } : pick;
        } catch (error) {
          if (abort.aborted) throw error;
          return pick;
        }
      }),
    );
  }

  if (deps.tours) {
    const tours = deps.tours;
    app.get<{ Params: { id: string } }>('/tours/:id/supplies', async (request, reply) => {
      const account = accountOf(request);
      if (!account) return unauthenticated(reply);
      if (!isRouteId(request.params.id) || !await tours.get(account.id, request.params.id)) return reply.code(404).send({ error: 'Tour not found' });
      return reply.header('cache-control', 'no-store').send(await tours.supplies(account.id, request.params.id));
    });
  }

  // --- Profile and "Mein Gear" -------------------------------------------------

  app.get('/profile', async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    return reply.header('cache-control', 'no-store').send(await store.get(account.id));
  });

  app.put<{ Body: { profile?: unknown } }>('/profile', { schema: { body: { type: 'object', required: ['profile'] } } }, async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    const doc = await store.patch(account.id, { profile: sanitizeProfile(request.body.profile), updatedAt: new Date(now()).toISOString() });
    return reply.header('cache-control', 'no-store').send(doc);
  });

  app.get('/gear', async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    return reply.header('cache-control', 'no-store').send({ gear: (await store.get(account.id)).gear });
  });

  app.put<{ Body: { gear?: unknown } }>('/gear', { schema: { body: { type: 'object', required: ['gear'] } } }, async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    const doc = await store.patch(account.id, { gear: sanitizeGear(request.body.gear, newId), updatedAt: new Date(now()).toISOString() });
    return reply.header('cache-control', 'no-store').send({ gear: doc.gear });
  });

  // --- Gear for a trip -----------------------------------------------------------

  async function researchItem(line: GearLine, trip: TripSummary, meter: Meter, abort: AbortSignal, progress: Progress, comment: string): Promise<GearResearch> {
    const key = line.query.toLowerCase().trim();
    const cached = comment ? undefined : tiers.get(key);
    if (cached) {
      meter.cost.cachedSearches += 1;
      progress('recherchiert', line.name);
      return cached;
    }
    const searchedAt = new Date(now()).toISOString();
    try {
      const results = await search(line.query, meter, abort);
      if (results.length === 0) return { status: 'keine-treffer', picks: [], searchedAt, reason: 'The search found nothing.' };
      const { data, usage } = await geminiJson(
        config,
        deps.fetch,
        {
          system: TIER_SYSTEM,
          prompt: `Wanted: ${line.name} (${line.category}). Purpose: ${line.why}\nTour: ${trip.title}, ${trip.days.length} day(s), high point ${Math.max(...trip.days.map((d) => d.maxElevationM))} m.${comment ? `\nChange request for choosing suitable products: ${JSON.stringify(comment)}` : ''}\n\nSearch results:\n${sourcesBlock(results)}`,
          schema: tierSchema,
          timeoutMs: 40_000,
          temperature: 0,
          thinking: 'low',
        },
        abort,
      );
      meter.gemini(usage);
      const picks = await withPrices(validatePicks(data, results), meter, abort);
      const research: GearResearch = picks.length
        ? { status: 'ok', picks, searchedAt }
        : { status: 'keine-treffer', picks: [], searchedAt, reason: 'The search results named no verifiable product.' };
      if (!comment) tiers.set(key, research);
      progress('recherchiert', line.name);
      return research;
    } catch (error) {
      if (abort.aborted) throw error;
      return { status: 'fehler', picks: [], searchedAt, reason: (error as Error).message };
    }
  }

  app.post<{ Body: { trip?: unknown; routeId?: string; comment?: unknown } }>('/supplies/gear', async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    const parsed = parseTrip(request.body?.trip);
    if (!parsed.ok) return reply.code(400).send({ error: 'invalid-trip', message: parsed.reason });
    const { trip } = parsed;
    const revision = parseSupplyComment(request.body?.comment);
    if (!revision.ok) return reply.code(400).send({ error: 'invalid-comment', message: 'The change request is too long or invalid.' });
    const { comment } = revision;
    const { profile, gear: owned } = await store.get(account.id);

    const routeId = request.body?.routeId;
    const generation = deps.tours && isRouteId(routeId) ? await deps.tours.beginSupply(account.id, routeId) : undefined;
    if (routeId !== undefined && !generation) return reply.code(404).send({ error: 'tour-not-found', message: 'Tour not found in your account.' });
    if (comment && !config.geminiKey) return reply.code(503).send({ error: 'unavailable', message: 'Change requests cannot be processed right now.' });

    return stream<GearResult>(reply, async (abort, progress) => {
      const meter = new Meter(now);
      const notes: string[] = [];
      progress('Ausrüstung bestimmen');
      const needs: GearNeed[] = baseGearNeeds(trip);
      const matched = matchOwned(needs, owned);
      const previous = routeId ? (await deps.tours?.supplies(account.id, routeId))?.gear?.result : undefined;
      let aiAvailable = false;
      if (config.geminiKey) {
        try {
          const { data, usage } = await geminiJson(
            config,
            deps.fetch,
            {
              system: GEAR_SYSTEM,
              prompt: [
                describeTrip(trip),
                `Profile:\n${describeProfile(profile)}`,
                `Base kit (fixed):\n${needs.map((n) => `- ${n.id}: ${n.name} (${n.category})`).join('\n')}`,
                `Own gear:\n${owned.map((o) => `- ${o.id}: ${o.name} (${o.category}${o.note ? `, ${o.note}` : ''})`).join('\n') || '(nothing entered)'}`,
                ...(previous && comment ? [`Previous list:\n${previous.lines.map((line) => `- ${line.name}`).join('\n')}`] : []),
                ...(comment ? [`Change request: ${JSON.stringify(comment)}`] : []),
                `Tasks:\n1. extra: What does exactly this tour need in addition that the base kit lacks? At most 5 items, no duplicates, only sensible ones. ids x1, x2, …\n2. matches: Which own item covers which need (needId from the base kit or x1…)? Only clear cases; each own item at most once.`,
              ].join('\n\n'),
              schema: gearSchema,
              timeoutMs: 30_000,
              thinking: 'low',
            },
            abort,
          );
          meter.gemini(usage);
          aiAvailable = true;
          const src = (data ?? {}) as { extra?: unknown[]; matches?: unknown[] };
          const year = trip.startDate.slice(0, 4);
          const extraIds = new Map<string, string>();
          for (const raw of (src.extra ?? []).slice(0, 5)) {
            const e = (raw ?? {}) as Record<string, unknown>;
            const name = typeof e['name'] === 'string' ? e['name'].trim().slice(0, 80) : '';
            const category = GEAR_CATEGORIES.find((c) => c === e['category']) as GearCategory | undefined;
            if (!name || !category || needs.some((n) => n.name.toLowerCase() === name.toLowerCase())) continue;
            const id = `ki-${needs.length}`;
            if (typeof e['id'] === 'string') extraIds.set(e['id'], id);
            const query = typeof e['query'] === 'string' && e['query'].trim() ? e['query'].trim().slice(0, 120) : `${name} ${year} Test Preis`;
            needs.push({ id, name, category, why: typeof e['why'] === 'string' ? e['why'].slice(0, 200) : '', optional: e['optional'] === true, query, keywords: [name.toLowerCase()], from: 'ki' });
          }
          const used = new Set([...matched.values()].map((o) => o.id));
          for (const raw of src.matches ?? []) {
            const m = (raw ?? {}) as Record<string, unknown>;
            const needId = typeof m['needId'] === 'string' ? (extraIds.get(m['needId']) ?? m['needId']) : '';
            const item = owned.find((o) => o.id === m['ownedId']);
            if (!item || used.has(item.id) || matched.has(needId) || !needs.some((n) => n.id === needId)) continue;
            matched.set(needId, item);
            used.add(item.id);
          }
        } catch (error) {
          if (abort.aborted) throw error;
          if (comment || previous) throw new Error('The gear list could not be revised right now.');
          notes.push(`AI unavailable (${(error as Error).message}): base kit from fixed rules only.`);
        }
      } else {
        if (previous?.aiAvailable) throw new Error('The gear list could not be revised right now.');
        notes.push('Gemini not configured: base kit from fixed rules only.');
      }

      const lines: GearLine[] = needs.map((n) => ({ ...n, owned: matched.get(n.id) ?? null }));
      const searchAvailable = Boolean(config.tavilyKey && config.geminiKey);
      const chosen = new Set(toResearch(lines, maxResearch).map((l) => l.id));
      if (searchAvailable && chosen.size > 0) {
        progress('Produkte recherchieren', `${chosen.size} missing items`);
        const results = await Promise.all(lines.filter((l) => chosen.has(l.id)).map((l) => researchItem(l, trip, meter, abort, progress, comment).then((r) => [l.id, r] as const)));
        const byId = new Map(results);
        for (const line of lines) {
          const research = byId.get(line.id);
          if (research) line.research = research;
        }
      } else if (!searchAvailable) {
        notes.push('Product search unavailable (Tavily or Gemini not configured).');
      }
      for (const line of lines) {
        if (!line.owned && !line.research) line.research = { status: 'nicht-recherchiert', picks: [], reason: searchAvailable ? `At most ${maxResearch} missing items are researched per run.` : 'Product search unavailable.' };
      }
      notes.push('Prices come from the linked sources at search time and may have changed.');
      const result: GearResult = { lines, aiAvailable, searchAvailable, notes, cost: meter.done() };
      abort.throwIfAborted();
      return routeId && generation ? await deps.tours!.putSupply(account.id, routeId, 'gear', generation, result) as GearResult : result;
    });
  });

  // --- Meals for a trip ----------------------------------------------------------

  app.post<{ Body: { trip?: unknown; routeId?: string; comment?: unknown } }>('/supplies/meals', async (request, reply) => {
    const account = accountOf(request);
    if (!account) return unauthenticated(reply);
    const parsed = parseTrip(request.body?.trip);
    if (!parsed.ok) return reply.code(400).send({ error: 'invalid-trip', message: parsed.reason });
    const { trip } = parsed;
    const revision = parseSupplyComment(request.body?.comment);
    if (!revision.ok) return reply.code(400).send({ error: 'invalid-comment', message: 'The change request is too long or invalid.' });
    const { comment } = revision;
    const profile: Profile = (await store.get(account.id)).profile;
    const missing = missingForEnergy(profile);
    if (missing) return reply.code(400).send({ error: 'profile-incomplete', message: `${missing} Add this to your profile to calculate the daily need.` });
    if (!config.geminiKey) return reply.code(503).send({ error: 'unavailable', message: 'The meal plan needs Gemini, which is not set up on this server.' });

    const routeId = request.body?.routeId;
    const generation = deps.tours && isRouteId(routeId) ? await deps.tours.beginSupply(account.id, routeId) : undefined;
    if (routeId !== undefined && !generation) return reply.code(404).send({ error: 'tour-not-found', message: 'Tour not found in your account.' });

    return stream<MealsResult>(reply, async (abort, progress) => {
      const meter = new Meter(now);
      progress('Energiebedarf berechnen');
      const energy = estimateEnergy(profile, trip);
      const assumptions = [...energy.assumptions];
      if (trip.groupSize > 1) assumptions.push(`Shopping amounts for ${trip.groupSize} people, all calculated with your energy need.`);

      const year = trip.startDate.slice(0, 4);
      const diet = profile.diet === 'vegan' ? ' vegan' : profile.diet === 'vegetarian' ? ' vegetarisch' : '';
      const queries = [`Energieriegel${diet} Wandern dm Preis ${year}`];
      if (trip.days.some((d) => d.hours >= 3 || d.ascentM >= 800)) queries.push(`Decathlon Energiegel Kohlenhydrate Preis ${year}`);
      if (trip.days.some((d) => d.overnight === 'tent')) queries.push(`Trekkingnahrung gefriergetrocknet${diet} Preis ${year}`);
      else queries.push(`Studentenfutter Trockenfrüchte Wandern Proviant${diet} Preis`);

      let sources: SearchResult[] = [];
      if (config.tavilyKey) {
        progress('Produkte suchen', `${queries.length} searches`);
        const found = await Promise.all(queries.map((q) => search(q, meter, abort).catch(() => [] as SearchResult[])));
        const seen = new Set<string>();
        sources = found.flat().filter((r) => !seen.has(r.url) && seen.add(r.url)).slice(0, 14);
      }

      progress('Verpflegungsplan erstellen');
      const dayLines = trip.days.map((d, i) => {
        const e = energy.days[i]!;
        const carbs = e.carbsOnTrailG ? `, on the trail ${e.carbsOnTrailG.min}–${e.carbsOnTrailG.max} g carbohydrates` : '';
        return `Day ${d.day}: need ${e.totalKcal} kcal per person${carbs}.`;
      });
      const previous = routeId && comment ? (await deps.tours?.supplies(account.id, routeId))?.meals?.result : undefined;
      const { data, usage } = await geminiJson(
        config,
        deps.fetch,
        {
          system: MEAL_SYSTEM,
          prompt: [
            describeTrip(trip),
            `Energy need (calculated, pack ${energy.packKg} kg):\n${dayLines.join('\n')}`,
            `Group: ${trip.groupSize} person(s)`,
            `Profile:\n${describeProfile(profile)}`,
            ...(previous ? [`Previous meals:\n${previous.plan.days.map((day) =>
              `Day ${day.day}: ${day.meals.map((meal) => `${meal.slot} – ${meal.items.map((item) => item.name).join(', ')}`).join('; ')}`).join('\n')}`] : []),
            ...(comment ? [`Change request: ${JSON.stringify(comment)}`] : []),
            sources.length ? `Product search results:\n${sourcesBlock(sources)}` : 'No search results available: leave example and sourceUrl empty, estimate prices.',
          ].join('\n\n'),
          schema: mealSchema,
          timeoutMs: 75_000,
          temperature: 0.3,
          thinking: 'low',
        },
        abort,
      );
      meter.gemini(usage);
      const byUrl = new Map(sources.map((s) => [s.url, `${s.title}\n${s.content}`]));
      const plan = validateMealPlan(data, {
        days: trip.days.map((d) => d.day),
        allowedUrls: new Set(byUrl.keys()),
        priceInSource: (url, price) => priceAppears(price, byUrl.get(url) ?? ''),
      });
      const cited = new Set([...plan.shopping, ...plan.fuel].flatMap((s) => (s.sourceUrl ? [s.sourceUrl] : [])));
      const result: MealsResult = {
        energy: energy.days,
        packKg: energy.packKg,
        groupSize: trip.groupSize,
        assumptions,
        plan,
        balance: balance(plan, energy.days),
        totals: shoppingTotals(plan.shopping),
        sources: sources.filter((s) => cited.has(s.url)).map((s) => ({ title: s.title, url: s.url })),
        cost: meter.done(),
      };
      abort.throwIfAborted();
      return routeId && generation ? await deps.tours!.putSupply(account.id, routeId, 'meals', generation, result) as MealsResult : result;
    });
  });
}
