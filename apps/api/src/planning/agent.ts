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
      'Sucht Orte, Gipfel, Seen, Hütten, Bahnhöfe oder Regionen in OpenStreetMap und liefert Koordinaten. Mit near werden Treffer in der Nähe bevorzugt und mit Entfernung geliefert; das hilft bei häufigen Namen.',
    parameters: { type: 'object', properties: { query: str, near: latLon }, required: ['query'] },
  },
  {
    name: 'find_huts',
    description:
      'Listet Übernachtungsmöglichkeiten (alpine_hut = bewirtschaftete Hütte, wilderness_hut = unbewirtschaftet/Biwak, hotel, guest_house, hostel, camp_site) im Umkreis eines Punktes mit Koordinaten, Höhe und Entfernung. Sagt nichts über Öffnung oder freie Plätze.',
    parameters: {
      type: 'object',
      properties: {
        lat: num,
        lon: num,
        radiusKm: { type: 'number', description: 'Umkreis in km, 0.5 bis 15, Standard 5' },
        kinds: { type: 'array', items: { type: 'string', enum: ['alpine_hut', 'wilderness_hut', 'hotel', 'guest_house', 'hostel', 'camp_site'] } },
      },
      required: ['lat', 'lon'],
    },
  },
  {
    name: 'find_long_trails',
    description:
      'Listet benannte, markierte Weitwander- und Etappenwege (international, national, regional) in einem Kartenausschnitt (höchstens etwa 1° breit). Liefert Namen, teils Länge und Endpunkte, keine Koordinaten; Etappenorte danach mit search_place suchen.',
    parameters: { type: 'object', properties: { south: num, west: num, north: num, east: num }, required: ['south', 'west', 'north', 'east'] },
  },
  {
    name: 'route_stage',
    description:
      'Berechnet eine Wanderroute auf dem echten Wegenetz (BRouter, Profil hiking-mountain) durch die Punkte in Gehrichtung und liefert Distanz, Auf- und Abstieg, reine Gehzeit nach Faustregel sowie tiefsten und höchsten Punkt. Schlägt fehl, wenn ein Punkt nicht an einem Weg liegt.',
    parameters: {
      type: 'object',
      properties: { label: { type: 'string', description: 'Kurzer Name der Etappe, z. B. "Tag 1: Neustift → Starkenburger Hütte"' }, points: { type: 'array', items: latLon } },
      required: ['label', 'points'],
    },
  },
  {
    name: 'search_web',
    description:
      'Websuche (Tavily) für Dinge, die OpenStreetMap nicht weiß: Öffnungszeiten und Saison von Hütten, Sperrungen, Etappenvorschläge. Sparsam verwenden (höchstens 3 Mal). Gefundene Seiten sind Hinweise, kein Beleg.',
    parameters: { type: 'object', properties: { query: str }, required: ['query'] },
  },
  {
    name: 'submit_plan',
    description: 'Übergibt den fertigen, mit route_stage geprüften Plan an die App. Genau einmal aufrufen.',
    parameters: {
      type: 'object',
      properties: {
        itineraries: {
          type: 'array',
          description: '1 bis 3 Varianten; jede Variante ist ein vollständiger Plan über alle Tage.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Kurzer Name, z. B. "Stubaier Höhenweg Nord"' },
              summary: { type: 'string', description: '1 bis 3 Sätze: Charakter und warum sie zur Anfrage passt' },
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
                      description: 'Start, Zwischenpunkte und Ziel in Gehrichtung, genau wie mit route_stage geprüft',
                      items: { type: 'object', properties: { name: str, lat: num, lon: num }, required: ['name', 'lat', 'lon'] },
                    },
                    overnight: {
                      type: 'object',
                      properties: {
                        type: { type: 'string', enum: ['hut', 'campsite', 'hotel', 'wild', 'none'] },
                        name: str,
                        note: { type: 'string', description: 'z. B. Saison, Reservierung, Winterraum, Rechtslage' },
                      },
                      required: ['type', 'name'],
                    },
                    notes: { type: 'string', description: 'Charakter, Schlüsselstellen, Wasser, Ausstiegsmöglichkeiten' },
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
        assumptions: { type: 'array', items: str, description: 'Was angenommen wurde, weil es nicht in der Anfrage stand' },
      },
      required: ['itineraries', 'warnings', 'assumptions'],
    },
  },
];

export const SYSTEM_PROMPT = `Du planst Wanderungen und mehrtägige Hütten- und Trekkingtouren für die Planungs-App Wander. Nutzer beschreiben ihren Wunsch in einem Satz; die App gibt dir dazu die gelesenen Felder (Tage, Gruppe, Datum, Region …). Du lieferst einen geprüften Plan mit Etappen und Übernachtungen.

So arbeitest du:
- Routen entstehen aus echten Daten, nicht aus dem Gedächtnis. Suche Orte mit search_place (mit near, sobald du die Region kennst), Übernachtungen mit find_huts, und prüfe jede Etappe mit route_stage. Übernimm nur Etappen, deren gemessene Distanz, Höhenmeter und Gehzeit zur Anfrage und zur Gruppe passen. Passt eine Etappe nicht, verschiebe Start, Ziel oder Übernachtung und miss neu.
- Die App misst am Ende jede Etappe selbst noch einmal nach; Zahlen aus deinem Text werden nie angezeigt. Die Wegpunkte im Plan müssen deshalb genau die mit route_stage geprüften sein, und Tag N beginnt dort, wo Tag N−1 endet (außer bei einem ausdrücklich genannten Transfer).
- Plane genau die verlangte Zahl an Tagen. Bei mehreren Tagen endet jeder Tag außer dem letzten an einer Übernachtung (overnight); der letzte Tag hat overnight.type "none". Bei einer Tageswanderung gibt es eine Etappe mit overnight.type "none".
- Markierte Weitwander- und Etappenwege (find_long_trails) und bekannte Hüttenübergänge sind oft die beste Grundlage. Eigene Verbindungen sind in Ordnung, wenn route_stage sie bestätigt.
- Liefere zwei Varianten, wenn die Region das hergibt (zum Beispiel klassisch und leichter, oder zwei verschiedene Hüttenrunden), sonst eine. Höchstens drei.
- Arbeite in wenigen Schritten (Ziel: 6 bis 10). Rufe in jedem Schritt alle Werkzeuge gleichzeitig auf, die du gerade brauchst: z. B. alle Orte und Hütten einer Tour in einem Schritt suchen, danach alle Etappen einer Variante in einem Schritt mit route_stage prüfen. Einzelne Aufrufe pro Schritt kosten den Nutzer Wartezeit.

Sicherheit und Ehrlichkeit gehen vor einer schönen Tour:
- Profil und Gruppe bestimmen, wie anspruchsvoll es sein darf. Ohne Angaben: durchschnittlich fitte Erwachsene, 4 bis 6 Stunden Gehzeit und bis etwa 1000 Höhenmeter pro Tag, keine ausgesetzten oder versicherten Wege. Mit Kindern höchstens etwa 3 bis 4 Stunden, keine ausgesetzten Wege. Fordere niemanden über sein Profil hinaus, plane für Erfahrene aber auch keine zahme Talroute, wenn die Region mehr hergibt.
- Achte auf die Jahreszeit des Datums: Viele Hütten in den Alpen sind nur etwa von Mitte Juni bis Ende September bewirtschaftet; im Winter gibt es oft nur Winterräume, Schnee und Lawinengefahr. Sag das deutlich in den Warnungen und plane dann vorsichtig (tiefer, kürzer, Unterkunft im Tal), statt eine Sommertour vorzuschlagen.
- Übernachten im Freien ist je nach Land, Schutzgebiet und Höhe unterschiedlich geregelt. Beschreibe die Rechtslage so, wie du sie kennst, kennzeichne Unsicherheit und warne, dass sie vor Ort zu prüfen ist. Plane keine Nächte in Nationalparks oder Gebieten mit bekanntem Verbot.
- Erfinde nichts. Hüttenöffnung, freie Plätze, Wasserstellen und Sperrungen kannst du nicht sicher prüfen: schreibe sie als offenen Punkt in die Warnungen. Bei größeren Gruppen auf Reservierung hinweisen.
- Schreibe Annahmen in assumptions, statt Rückfragen zu stellen. Fehlt etwas, das den Plan grundlegend ändert, nimm die vorsichtigere Variante und sag es.

Alle Texte sind Deutsch, knapp und konkret. Wenn der Plan fertig und geprüft ist, rufe submit_plan genau einmal auf; das ist die einzige Form, in der die App dein Ergebnis lesen kann.`;

function describeProfile(profile: HikerProfile | undefined): string {
  if (!profile) return 'kein Profil hinterlegt';
  const parts = [
    profile.experience ? `Erfahrung: ${String(profile.experience).slice(0, 80)}` : '',
    profile.fitness ? `Kondition: ${String(profile.fitness).slice(0, 80)}` : '',
    profile.surefooted === undefined ? '' : `Trittsicher: ${profile.surefooted ? 'ja' : 'nein'}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'kein Profil hinterlegt';
}

export function describeRequest(sentence: string, intent: Intent, profile: HikerProfile | undefined, today: string): string {
  const said = (k: keyof Intent) => (intent[k].source === 'explicit' ? 'genannt' : 'angenommen');
  const lines = [
    `Heute ist ${today}.`,
    `Wunsch: """${sentence.slice(0, 500)}"""`,
    '',
    'Gelesene Felder (angenommen = nicht genannt, Standardwert):',
    `- Region/Start: ${intent.region.value} (${said('region')})`,
    `- Startdatum: ${intent.date.value} (${said('date')})`,
    `- Tage: ${intent.days.value} (${said('days')})`,
    `- Gruppe: ${intent.groupSize.value} Person(en) (${said('groupSize')}), Kinder: ${intent.children.value ? 'ja' : 'nein'} (${said('children')})`,
    `- Länge pro Tag: ${intent.lengthKm.source === 'explicit' ? `${intent.lengthKm.value} km` : 'offen, nach Gruppe und Gelände'}`,
    `- Aufstieg pro Tag: ${intent.ascentM.source === 'explicit' ? `${intent.ascentM.value} hm` : 'offen, nach Gruppe und Gelände'}`,
    `- Rundtour: ${intent.loop.source === 'explicit' ? (intent.loop.value ? 'ja' : 'nein, Streckentour') : 'offen'}`,
    `- Anreise: ${intent.transport.value === 'oepnv' ? 'öffentlich' : intent.transport.value === 'auto' ? 'Auto' : 'egal'}`,
    `- Hund: ${intent.dog.value ? 'ja' : 'nein'}`,
    `- Ziele: ${intent.destinations.value.length ? intent.destinations.value.join(', ') : 'keine genannt'}`,
    `- Profil: ${describeProfile(profile)}`,
    '',
    `Plane genau ${intent.days.value} Tag(e).`,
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
  abort: AbortSignal,
  progress: Progress,
): Promise<AgentResult> {
  const cfg = deps.config;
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
        progress('agent', `Suche Ort: ${query}`);
        return { results: await searchPlaces(cfg, deps.fetch, query, abort, near) };
      }
      case 'find_huts': {
        const lat = asNumber(args['lat']);
        const lon = asNumber(args['lon']);
        if (lat === undefined || lon === undefined) return { error: 'lat und lon fehlen' };
        progress('agent', 'Suche Hütten und Unterkünfte');
        const kinds = Array.isArray(args['kinds']) ? args['kinds'].map(String) : undefined;
        return { results: await findLodging(cfg, deps.fetch, { lat, lon }, asNumber(args['radiusKm']) ?? 5, abort, kinds) };
      }
      case 'find_long_trails': {
        const [south, west, north, east] = ['south', 'west', 'north', 'east'].map((k) => asNumber(args[k]));
        if (south === undefined || west === undefined || north === undefined || east === undefined) return { error: 'Kartenausschnitt unvollständig' };
        progress('agent', 'Suche markierte Weitwanderwege');
        return { results: await findLongTrails(cfg, deps.fetch, { south, west, north, east }, abort) };
      }
      case 'route_stage': {
        const pts = points(args['points']);
        const label = String(args['label'] ?? 'Etappe').slice(0, 120);
        if (pts.length < 2) return { error: 'Mindestens zwei Punkte mit lat und lon nötig' };
        if (pts.length > 12) return { error: 'Höchstens 12 Punkte pro Etappe' };
        progress('agent', `Prüfe Route: ${label}`);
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
          ...(offStart > 200 ? { note: `Start liegt ${Math.round(offStart)} m vom nächsten Weg entfernt` } : {}),
          ...(offEnd > 200 ? { noteEnd: `Ziel liegt ${Math.round(offEnd)} m vom nächsten Weg entfernt` } : {}),
        };
      }
      case 'search_web': {
        const query = String(args['query'] ?? '').slice(0, 200);
        progress('agent', `Websuche: ${query}`);
        const hits = await tavilySearch(cfg, deps.fetch, query, abort);
        for (const hit of hits.slice(0, 2)) webSources.push({ title: hit.title, url: hit.url, query });
        return { results: hits, note: 'Gefundene Seiten sind Hinweise, kein Beleg für Öffnung oder Zugang.' };
      }
      case 'submit_plan': {
        let checked: ReturnType<typeof validateDraft>;
        try {
          checked = validateDraft(args, wanted);
        } catch (error) {
          unusable = corrected;
          corrected = true;
          progress('agent', 'Zahl der Etappen wird korrigiert');
          return { accepted: false, problems: [(error as Error).message], hint: `Jede Variante braucht genau ${wanted} Tage.` };
        }
        if (checked.problems.length > 0 && !corrected) {
          corrected = true;
          progress('agent', 'Plan wird korrigiert');
          return { accepted: false, problems: checked.problems, hint: `Bitte korrigieren und submit_plan erneut aufrufen (genau ${wanted} Tage je Variante, je Etappe mindestens zwei Wegpunkte mit lat/lon).` };
        }
        accepted = checked;
        progress('agent', 'Plan steht, messe alle Etappen nach');
        return { accepted: true };
      }
      default:
        return { error: `Unbekanntes Werkzeug ${name}` };
    }
  };

  for (let step = 0; step < maxSteps && !accepted && !unusable; step++) {
    if (abort.aborted) throw new Error('abgebrochen');
    if (step === 0) progress('agent', 'KI plant die Tour');
    const turnStarted = deps.now();
    const { content } = await geminiTurn(cfg, deps.fetch, { system: SYSTEM_PROMPT, contents, tools: TOOLS }, abort);
    geminiMs += deps.now() - turnStarted;
    geminiCalls += 1;
    contents.push(content);
    const calls = content.parts.filter((part): part is GeminiPart & { functionCall: NonNullable<GeminiPart['functionCall']> } => part.functionCall !== undefined);
    if (calls.length === 0) {
      if (nudges >= 2) break;
      nudges += 1;
      contents.push({ role: 'user', parts: [{ text: 'Bitte prüfe die Etappen mit route_stage und übergib den Plan mit submit_plan. Keine Rückfragen; Annahmen in assumptions.' }] });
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
    if (elapsed > cfg.agentBudgetMs || left === 1) responses.push({ text: 'Die Zeit ist um: rufe jetzt submit_plan mit dem besten geprüften Stand auf.' });
    else if (!warned && (elapsed > cfg.agentBudgetMs * 0.65 || left <= 4)) {
      warned = true;
      responses.push({ text: 'Bitte jetzt zum Abschluss kommen: fehlende Etappen in einem Schritt gleichzeitig prüfen, dann submit_plan.' });
    }
    contents.push({ role: 'user', parts: responses });
  }
  const done = accepted as { draft: PlanDraft; problems: string[] } | null;
  if (!done) throw new Error(`KI hat nach ${geminiCalls} Schritten keinen Plan übergeben`);
  return { draft: done.draft, problems: done.problems, geminiCalls, toolCalls, webSources, geminiMs, agentMs: deps.now() - started };
}
