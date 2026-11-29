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
    write({ type: 'error', message: controller.signal.aborted ? 'abgebrochen' : (error as Error).message });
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

const GEAR_SYSTEM = `Du bist erfahrene:r Bergführer:in und stellst die Ausrüstung für eine Wanderung zusammen. Antworte knapp, auf Deutsch, als JSON nach Schema. Berücksichtige einen Änderungswunsch bei sinnvollen zusätzlichen Teilen und eindeutigen Zuordnungen. Die Grundausstattung bleibt erhalten. Suchanfragen enthalten nur Angaben zum Produkt, keine persönlichen Daten.`;

const TIER_SYSTEM = `Du empfiehlst Outdoor-Produkte ausschließlich anhand der mitgelieferten Suchergebnisse.
Regeln, die nie gebrochen werden:
- Nenne nur Produkte, deren Marke und Modellname wörtlich in einem Auszug stehen. Nichts aus eigenem Wissen ergänzen.
- sourceUrl ist exakt eine der angegebenen URLs, und zwar die, in deren Auszug das Produkt steht.
- priceEur nur, wenn genau dieser Euro-Preis für dieses Produkt im selben Auszug steht; sonst null. Keine Schätzungen, keine Umrechnung.
- Ein Produkt je Preisklasse: Budget (günstig, solide), Mittelklasse (bestes Preis-Leistungs-Verhältnis), Premium (leichter oder robuster, teurer). Lieber eine Stufe weglassen als etwas erfinden.
- Bevorzuge deutsche Shops und Testseiten, Preise in Euro.
- why: ein kurzer Satz, warum das Produkt zu dieser Tour passt.`;

const MEAL_SYSTEM = `Du stellst die Verpflegung für eine Wander- oder Trekkingtour zusammen. Du bekommst die Etappen, den berechneten Energiebedarf pro Person und Tag, das Profil und Suchergebnisse zu aktuellen Produkten.

Der Plan:
- Pro Tag die Mahlzeiten Frühstück, Unterwegs, Mittag, Abend mit je zwei bis vier Positionen; kcal und Kohlenhydrate (carbsG) pro Position mit realistischen Nährwerten. Wiederhole bewährte Mahlzeiten, das vereinfacht den Einkauf.
- Triff an jedem Tag den angegebenen Bedarf auf etwa 10 % genau. Die App addiert deine kcal-Angaben selbst und zeigt sie neben dem Bedarf, rechne also ehrlich.
- Mengen in days gelten pro Person; Mengen in shopping für die ganze Gruppe und die ganze Tour.
- Übernachtung auf Hütte oder im Hotel: Abendessen am Ankunftstag und Frühstück am nächsten Morgen gibt es dort (origin "unterkunft", realistisch geschätzte kcal, z. B. Halbpension); sie kommen nicht in die Einkaufsliste. Sag das im Tageshinweis.
- Letzter Tag ohne Übernachtung: Das Abendessen findet nach der Tour zu Hause oder im Tal statt (origin "unterwegs kaufen"), es wird nicht eingepackt und nicht eingekauft. Das Frühstück am ersten Tag gibt es vor dem Start (origin "mitnehmen").
- Getragenes Essen kaloriendicht (Richtwert mindestens 400 kcal pro 100 g). Warme Mahlzeiten aus eigenem Vorrat nur bei Zeltübernachtung (Kocher).
- Unterwegs: bei mehr als zwei Stunden Anstrengung 30–60 g Kohlenhydrate pro Stunde. Gels nur bei langen, steilen Anstiegen oder als Reserve; sag ehrlich, wenn sie nicht nötig sind.
- Ernährungsweise und Allergien aus dem Profil sind verbindlich. Berücksichtige einen Änderungswunsch nur im Rahmen dieser Regeln. Erhalte passende Teile eines bisherigen Plans.
- Passe an Fitness und Anstrengung jedes Tages an.

Einkauf in Deutschland vor der Abreise:
- shop: dm (Riegel, Nüsse, Trockenfrüchte, Elektrolyte), Decathlon (Gels, Riegel, Isopulver, Trekkingnahrung), Supermarkt (Grundnahrungsmittel), Outdoor-Fachhandel (gefriergetrocknete Mahlzeiten, Gas) oder Unterwegs nachkaufen.
- example (konkretes Produkt) und sourceUrl nur, wenn das Produkt in einem der Suchergebnisse steht; sourceUrl ist dann exakt dessen URL. Sonst beide leer lassen.
- priceEur: der Preis aus dem Suchergebnis, wenn er dort steht; sonst eine grobe Schätzung.
- weightG: Gewicht der Position in Gramm.
- notes: offene Punkte und Unsicherheiten (z. B. ob Läden unterwegs geöffnet sind, Preise teils geschätzt).

Alle Texte auf Deutsch, knapp und konkret.`;

const gearSchema = S.obj({
  extra: S.arr(
    S.obj({
      id: S.str('x1, x2, …'),
      name: S.str(),
      category: S.str(undefined, GEAR_CATEGORIES),
      why: S.str('ein kurzer Satz'),
      optional: S.bool(),
      query: S.str('deutsche Websuche nach aktuellen Produkten mit Jahr, z. B. "beste leichte Daunenjacke 2026 Test Preis"'),
    }),
    'höchstens 5 zusätzliche, tourspezifische Teile',
  ),
  matches: S.arr(S.obj({ needId: S.str(), ownedId: S.str() }), 'eigenes Gear, das einen Bedarf deckt'),
});

const tierSchema = S.obj({
  tiers: S.arr(
    S.obj({
      tier: S.str(undefined, TIERS),
      product: S.str('Modellname ohne Marke'),
      brand: S.str(),
      priceEur: S.num('Preis in EUR aus dem Auszug, sonst null', true),
      sourceUrl: S.str(),
      why: S.str(),
    }),
  ),
});

const itemSchema = S.obj({ name: S.str(), amount: S.str('pro Person'), kcal: S.num(), carbsG: S.num(), origin: S.str(undefined, ITEM_ORIGINS) });
const mealSchema = S.obj({
  strategy: S.str('2–3 Sätze zur Idee hinter dem Plan'),
  days: S.arr(S.obj({ day: S.num(), meals: S.arr(S.obj({ slot: S.str(undefined, MEAL_SLOTS), items: S.arr(itemSchema) })), note: S.str('Hinweis des Tages oder leer') })),
  shopping: S.arr(
    S.obj(
      {
        product: S.str('Produktart'),
        example: S.str('konkretes Produkt aus einem Suchergebnis oder leer'),
        quantity: S.str('für die ganze Gruppe und Tour'),
        shop: S.str(undefined, SHOPS),
        weightG: S.num(),
        priceEur: S.num(),
        sourceUrl: S.str('URL aus den Suchergebnissen oder leer'),
      },
      ['example', 'sourceUrl'],
    ),
  ),
  fuel: S.arr(S.obj({ product: S.str(), shop: S.str(), when: S.str(), why: S.str(), sourceUrl: S.str() }, ['sourceUrl']), 'Snacks, Riegel, Gels'),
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
    reply.code(401).header('cache-control', 'no-store').send({ error: 'unauthenticated', message: 'Bitte anmelden.', login: '/api/auth/login' });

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
      if (!isRouteId(request.params.id) || !await tours.get(account.id, request.params.id)) return reply.code(404).send({ error: 'Tour nicht gefunden' });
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
      if (results.length === 0) return { status: 'keine-treffer', picks: [], searchedAt, reason: 'Die Suche fand nichts.' };
      const { data, usage } = await geminiJson(
        config,
        deps.fetch,
        {
          system: TIER_SYSTEM,
          prompt: `Gesucht: ${line.name} (${line.category}). Zweck: ${line.why}\nTour: ${trip.title}, ${trip.days.length} Tag(e), höchster Punkt ${Math.max(...trip.days.map((d) => d.maxElevationM))} m.${comment ? `\nÄnderungswunsch zur Auswahl geeigneter Produkte: ${JSON.stringify(comment)}` : ''}\n\nSuchergebnisse:\n${sourcesBlock(results)}`,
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
        : { status: 'keine-treffer', picks: [], searchedAt, reason: 'In den Suchergebnissen stand kein belegbares Produkt.' };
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
    if (!revision.ok) return reply.code(400).send({ error: 'invalid-comment', message: 'Der Änderungswunsch ist zu lang oder ungültig.' });
    const { comment } = revision;
    const { profile, gear: owned } = await store.get(account.id);

    const routeId = request.body?.routeId;
    const generation = deps.tours && isRouteId(routeId) ? await deps.tours.beginSupply(account.id, routeId) : undefined;
    if (routeId !== undefined && !generation) return reply.code(404).send({ error: 'tour-not-found', message: 'Tour im Konto nicht gefunden.' });
    if (comment && !config.geminiKey) return reply.code(503).send({ error: 'unavailable', message: 'Änderungswünsche können gerade nicht verarbeitet werden.' });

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
                `Profil:\n${describeProfile(profile)}`,
                `Grundausstattung (steht fest):\n${needs.map((n) => `- ${n.id}: ${n.name} (${n.category})`).join('\n')}`,
                `Eigenes Gear:\n${owned.map((o) => `- ${o.id}: ${o.name} (${o.category}${o.note ? `, ${o.note}` : ''})`).join('\n') || '(nichts eingetragen)'}`,
                ...(previous && comment ? [`Bisherige Liste:\n${previous.lines.map((line) => `- ${line.name}`).join('\n')}`] : []),
                ...(comment ? [`Änderungswunsch: ${JSON.stringify(comment)}`] : []),
                `Aufgaben:\n1. extra: Was braucht genau diese Tour zusätzlich, das in der Grundausstattung fehlt? Höchstens 5 Teile, keine Dubletten, nur Sinnvolles. ids x1, x2, …\n2. matches: Welches eigene Teil deckt welchen Bedarf (needId aus der Grundausstattung oder x1…)? Nur eindeutige Fälle; jedes eigene Teil höchstens einmal.`,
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
          if (comment || previous) throw new Error('Die Ausrüstungsliste konnte gerade nicht überarbeitet werden.');
          notes.push(`KI nicht erreichbar (${(error as Error).message}): nur Grundausstattung nach festen Regeln.`);
        }
      } else {
        if (previous?.aiAvailable) throw new Error('Die Ausrüstungsliste konnte gerade nicht überarbeitet werden.');
        notes.push('Gemini nicht konfiguriert: nur Grundausstattung nach festen Regeln.');
      }

      const lines: GearLine[] = needs.map((n) => ({ ...n, owned: matched.get(n.id) ?? null }));
      const searchAvailable = Boolean(config.tavilyKey && config.geminiKey);
      const chosen = new Set(toResearch(lines, maxResearch).map((l) => l.id));
      if (searchAvailable && chosen.size > 0) {
        progress('Produkte recherchieren', `${chosen.size} fehlende Teile`);
        const results = await Promise.all(lines.filter((l) => chosen.has(l.id)).map((l) => researchItem(l, trip, meter, abort, progress, comment).then((r) => [l.id, r] as const)));
        const byId = new Map(results);
        for (const line of lines) {
          const research = byId.get(line.id);
          if (research) line.research = research;
        }
      } else if (!searchAvailable) {
        notes.push('Produktsuche nicht verfügbar (Tavily oder Gemini nicht konfiguriert).');
      }
      for (const line of lines) {
        if (!line.owned && !line.research) line.research = { status: 'nicht-recherchiert', picks: [], reason: searchAvailable ? `Pro Lauf werden höchstens ${maxResearch} fehlende Teile recherchiert.` : 'Produktsuche nicht verfügbar.' };
      }
      notes.push('Preise stammen aus den verlinkten Quellen zum Suchzeitpunkt und können sich geändert haben.');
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
    if (!revision.ok) return reply.code(400).send({ error: 'invalid-comment', message: 'Der Änderungswunsch ist zu lang oder ungültig.' });
    const { comment } = revision;
    const profile: Profile = (await store.get(account.id)).profile;
    const missing = missingForEnergy(profile);
    if (missing) return reply.code(400).send({ error: 'profile-incomplete', message: `${missing} Bitte im Profil ergänzen, dann lässt sich der Bedarf pro Tag berechnen.` });
    if (!config.geminiKey) return reply.code(503).send({ error: 'unavailable', message: 'Der Verpflegungsplan braucht Gemini, das auf diesem Server nicht eingerichtet ist.' });

    const routeId = request.body?.routeId;
    const generation = deps.tours && isRouteId(routeId) ? await deps.tours.beginSupply(account.id, routeId) : undefined;
    if (routeId !== undefined && !generation) return reply.code(404).send({ error: 'tour-not-found', message: 'Tour im Konto nicht gefunden.' });

    return stream<MealsResult>(reply, async (abort, progress) => {
      const meter = new Meter(now);
      progress('Energiebedarf berechnen');
      const energy = estimateEnergy(profile, trip);
      const assumptions = [...energy.assumptions];
      if (trip.groupSize > 1) assumptions.push(`Einkaufsmengen für ${trip.groupSize} Personen, alle mit deinem Energiebedarf gerechnet.`);

      const year = trip.startDate.slice(0, 4);
      const diet = profile.diet === 'vegan' ? ' vegan' : profile.diet === 'vegetarian' ? ' vegetarisch' : '';
      const queries = [`Energieriegel${diet} Wandern dm Preis ${year}`];
      if (trip.days.some((d) => d.hours >= 3 || d.ascentM >= 800)) queries.push(`Decathlon Energiegel Kohlenhydrate Preis ${year}`);
      if (trip.days.some((d) => d.overnight === 'tent')) queries.push(`Trekkingnahrung gefriergetrocknet${diet} Preis ${year}`);
      else queries.push(`Studentenfutter Trockenfrüchte Wandern Proviant${diet} Preis`);

      let sources: SearchResult[] = [];
      if (config.tavilyKey) {
        progress('Produkte suchen', `${queries.length} Suchen`);
        const found = await Promise.all(queries.map((q) => search(q, meter, abort).catch(() => [] as SearchResult[])));
        const seen = new Set<string>();
        sources = found.flat().filter((r) => !seen.has(r.url) && seen.add(r.url)).slice(0, 14);
      }

      progress('Verpflegungsplan erstellen');
      const dayLines = trip.days.map((d, i) => {
        const e = energy.days[i]!;
        const carbs = e.carbsOnTrailG ? `, unterwegs ${e.carbsOnTrailG.min}–${e.carbsOnTrailG.max} g Kohlenhydrate` : '';
        return `Tag ${d.day}: Bedarf ${e.totalKcal} kcal pro Person${carbs}.`;
      });
      const previous = routeId && comment ? (await deps.tours?.supplies(account.id, routeId))?.meals?.result : undefined;
      const { data, usage } = await geminiJson(
        config,
        deps.fetch,
        {
          system: MEAL_SYSTEM,
          prompt: [
            describeTrip(trip),
            `Energiebedarf (berechnet, Rucksack ${energy.packKg} kg):\n${dayLines.join('\n')}`,
            `Gruppe: ${trip.groupSize} Person(en)`,
            `Profil:\n${describeProfile(profile)}`,
            ...(previous ? [`Bisherige Mahlzeiten:\n${previous.plan.days.map((day) =>
              `Tag ${day.day}: ${day.meals.map((meal) => `${meal.slot} – ${meal.items.map((item) => item.name).join(', ')}`).join('; ')}`).join('\n')}`] : []),
            ...(comment ? [`Änderungswunsch: ${JSON.stringify(comment)}`] : []),
            sources.length ? `Suchergebnisse zu Produkten:\n${sourcesBlock(sources)}` : 'Keine Suchergebnisse verfügbar: example und sourceUrl leer lassen, Preise schätzen.',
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
