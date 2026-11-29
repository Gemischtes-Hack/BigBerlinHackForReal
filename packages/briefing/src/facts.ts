import { evidenceStatusAt, hazardPassage, isEvidenceAvailable, type Evidence, type Tour } from '@wander/contracts';
import { CATEGORY, KIND, clock, day, decimal, duration, km, localDate, metres, when } from './format.ts';
import { REGIONAL_BULLETIN_SOURCE, type BriefingFact, type BriefingLang, type BriefingSource, type BulletinSummary, type FactTopic } from './model.ts';

export interface FactOptions {
  lang: BriefingLang;
  /** Instant the briefing is made; decides which saved evidence reads stale. */
  now: string;
  bulletin?: BulletinSummary | undefined;
}

const LIMITS = { cautions: 6, weather: 4, huts: 4, stops: 3, transport: 3, unassessed: 4, regional: 3 } as const;

const at = (lang: BriefingLang, n: number) => (lang === 'de' ? `Etappe ${n}` : `stage ${n}`);
const along = (lang: BriefingLang, metresAlong: number) => `km ${decimal(metresAlong / 1000, lang)}`;
const sourceName = (evidence: Evidence) => evidence.model ? `${evidence.model.name} (${evidence.provider.name})` : evidence.provider.name;
const quote = (lang: BriefingLang, text: string) => (lang === 'de' ? text : `Source note: "${text}"`);

/**
 * Turns the saved tour into ordered, sourced statements. Nothing here is
 * inferred beyond arithmetic on stored values; absent data becomes a gap.
 */
export function buildBriefingFacts(tour: Tour, options: FactOptions): BriefingFact[] {
  const { lang, now } = options;
  const de = lang === 'de';
  const tz = tour.timeZone;
  const facts: BriefingFact[] = [];
  const add = (topic: FactTopic, text: string, sourceIds: string[], required = false) =>
    facts.push({ id: `f${facts.length + 1}`, topic, text, required, sourceIds: [...new Set(sourceIds)] });
  const evidence = new Map(tour.evidence.map((entry) => [entry.id, entry]));
  const ofKind = (kind: Evidence['kind']) => tour.evidence.filter((entry) => entry.kind === kind);
  const routeSources = [...ofKind('route'), ...ofKind('terrain')].map(({ id }) => id);
  const stageNo = new Map(tour.stages.map((stage, index) => [stage.id, index + 1]));
  const first = tour.stages[0]!;
  const last = tour.stages[tour.stages.length - 1]!;
  const sum = (pick: (stage: Tour['stages'][number]) => number) => tour.stages.reduce((total, stage) => total + pick(stage), 0);

  // --- overview and stages
  const n = tour.stages.length;
  const sameDay = localDate(first.departureAt, tz) === localDate(last.arrivalAt, tz);
  const arrival = sameDay ? clock(last.arrivalAt, tz) : when(last.arrivalAt, tz, lang);
  add('overview', de
    ? `${tour.title}: ${n} ${n === 1 ? 'Etappe' : 'Etappen'}, ${km(sum((s) => s.distanceM), lang)}, ${metres(sum((s) => s.ascentM))} Aufstieg und ${metres(sum((s) => s.descentM))} Abstieg. Start ${when(first.departureAt, tz, lang)}, Ankunft ${sameDay ? 'um ' : ''}${arrival}.`
    : `${tour.title}: ${n} ${n === 1 ? 'stage' : 'stages'}, ${km(sum((s) => s.distanceM), lang)}, ${metres(sum((s) => s.ascentM))} of ascent and ${metres(sum((s) => s.descentM))} of descent. Start ${when(first.departureAt, tz, lang)}, arrival ${sameDay ? 'at ' : ''}${arrival}.`,
  routeSources, true);
  if (tour.synthetic) add('overview', de ? 'Das ist ein erfundenes Beispiel und nicht zur Navigation gedacht.' : 'This is an invented example and not meant for navigation.', routeSources, true);
  if (n > 1) {
    tour.stages.forEach((stage, index) => {
      const nextDay = localDate(stage.departureAt, tz) !== localDate(first.departureAt, tz);
      const start = nextDay ? when(stage.departureAt, tz, lang) : `${de ? 'um' : 'at'} ${clock(stage.departureAt, tz)}`;
      add('stage', de
        ? `${at(lang, index + 1)}, ${stage.from.name} → ${stage.to.name}: los ${start}, an um ${clock(stage.arrivalAt, tz)}, ${km(stage.distanceM, lang)} und ${metres(stage.ascentM)} Aufstieg.`
        : `Stage ${index + 1}, ${stage.from.name} → ${stage.to.name}: leave ${start}, arrive at ${clock(stage.arrivalAt, tz)}, ${km(stage.distanceM, lang)} and ${metres(stage.ascentM)} of ascent.`,
      routeSources);
    });
  }

  // --- hazards, in walking order; timed windows against the planned passage
  const hazards = [...tour.hazards].sort((a, b) => (stageNo.get(a.stageId)! - stageNo.get(b.stageId)!) || a.fromM - b.fromM);
  let cautions = 0;
  let skipped = 0;
  for (const hazard of hazards) {
    const passage = hazardPassage(tour, hazard);
    if (hazard.severity === 'caution' && (cautions += 1) > LIMITS.cautions) { skipped += 1; continue; }
    const label = hazard.severity === 'hazard' ? (de ? 'Gefahr' : 'Hazard') : de ? 'Vorsicht' : 'Caution';
    const title = de ? hazard.title : `${CATEGORY[hazard.category].en} ("${hazard.title}")`;
    const where = `${de ? 'auf' : 'on'} ${at(lang, stageNo.get(hazard.stageId)!)}, ${along(lang, hazard.fromM)} ${de ? 'bis' : 'to'} ${decimal(hazard.toM / 1000, lang)}`;
    const passDate = localDate(passage.enterAt, tz);
    const bound = (instant: string) => (localDate(instant, tz) === passDate ? clock(instant, tz) : when(instant, tz, lang));
    const enter = clock(passage.enterAt, tz);
    let text: string;
    if (hazard.window === null) {
      text = de ? `${label}: ${title} ${where}, nach Plan gegen ${enter}.` : `${label}: ${title} ${where}, reached around ${enter} as planned.`;
    } else {
      const { from, until } = hazard.window;
      const window = from && until ? (de ? `von ${bound(from)} bis ${bound(until)}` : `from ${bound(from)} to ${bound(until)}`)
        : from ? (de ? `ab ${bound(from)}` : `from ${bound(from)}`) : de ? `bis ${bound(until!)}` : `until ${bound(until!)}`;
      text = de
        ? `${label}: ${title} ${where}, Zeitfenster ${window}. Nach Plan bist du um ${enter} dort, ${passage.active ? 'das Zeitfenster gilt dann' : 'also außerhalb des Zeitfensters'}.`
        : `${label}: ${title} ${where}, time window ${window}. As planned you pass at ${enter}, ${passage.active ? 'inside the window' : 'outside the window'}.`;
    }
    add('hazard', text, hazard.evidenceIds, hazard.severity === 'hazard' || passage.active);
  }
  if (skipped > 0) add('hazard', de ? `Dazu ${skipped} weitere Vorsichtshinweise auf der Karte.` : `${skipped} more caution notes are on the map.`, []);

  // --- forecast sources with their extremes along the route
  for (const source of ofKind('weather').filter(isEvidenceAvailable).slice(0, LIMITS.weather)) {
    const values = tour.stages.flatMap((stage) => stage.profile.filter((sample) => sample.weather.evidenceId === source.id && sample.weather.values).map((sample) => sample.weather.values!));
    const snapshots = (tour.weatherSnapshots ?? []).filter((sample) => sample.evidenceId === source.id);
    const temps = [...values.map((v) => v.temperatureC), ...snapshots.map((s) => s.temperatureC)];
    const winds = [...values.map((v) => v.windSpeedKmh), ...snapshots.filter((s) => s.windType === 'mean').map((s) => s.windKmh)];
    const gusts = [...values.flatMap((v) => (v.windGustKmh === null ? [] : [v.windGustKmh])), ...snapshots.filter((s) => s.windType === 'gust').map((s) => s.windKmh)];
    const rain = [...values.map((v) => v.precipitationMmPerH), ...snapshots.flatMap((s) => (s.precipitationMmPerH === null ? [] : [s.precipitationMmPerH]))];
    const freezing = values.flatMap((v) => (v.freezingLevelM === null ? [] : [v.freezingLevelM]));
    const head = de
      ? `Wetter laut ${sourceName(source)}, ausgegeben ${when(source.issuedAt, tz, lang)}${source.valid.until ? `, gültig bis ${when(source.valid.until, tz, lang)}` : ''}`
      : `Weather from ${sourceName(source)}, issued ${when(source.issuedAt, tz, lang)}${source.valid.until ? `, valid until ${when(source.valid.until, tz, lang)}` : ''}`;
    const parts: string[] = [];
    if (temps.length) {
      const lo = decimal(Math.min(...temps), lang, 0);
      const hi = decimal(Math.max(...temps), lang, 0);
      parts.push(lo === hi ? `${lo} °C` : `${lo} ${de ? 'bis' : 'to'} ${hi} °C`);
    }
    if (winds.length) parts.push(`${de ? 'Wind bis' : 'wind up to'} ${decimal(Math.max(...winds), lang, 0)} km/h`);
    if (gusts.length) parts.push(`${de ? 'Böen bis' : 'gusts up to'} ${decimal(Math.max(...gusts), lang, 0)} km/h`);
    const wettest = Math.max(...rain);
    if (rain.length) parts.push(wettest === 0 ? (de ? 'kein Niederschlag' : 'no precipitation') : `${de ? 'Niederschlag bis' : 'precipitation up to'} ${decimal(wettest, lang)} mm/h`);
    if (freezing.length) parts.push(`${de ? 'Nullgradgrenze ab' : 'freezing level from'} ${metres(Math.min(...freezing))}`);
    const partial = source.coverage.extent === 'partial' ? (de ? ' Die Quelle deckt nur einen Teil der Route ab.' : ' The source covers only part of the route.') : '';
    add('weather', `${head}: ${parts.length ? parts.join(', ') : de ? 'keine Werte entlang der Route' : 'no values along the route'}.${partial}`, [source.id], true);
  }

  // --- daylight per local day against the last arrival of that day
  if (tour.daylight.length === 0) {
    const ids = ofKind('daylight').map(({ id }) => id);
    add('daylight', de ? 'Sonnenaufgang und Sonnenuntergang sind in dieser Tour nicht gespeichert.' : 'Sunrise and sunset are not stored with this tour.', ids, true);
  }
  for (const light of tour.daylight) {
    const stages = tour.stages.filter((stage) => localDate(stage.arrivalAt, tz) === light.date);
    const starts = tour.stages.filter((stage) => localDate(stage.departureAt, tz) === light.date);
    if (stages.length === 0 && starts.length === 0) continue;
    const sentences = [de ? `Sonnenuntergang am ${day(light.sunsetAt, tz, lang)} um ${clock(light.sunsetAt, tz)}.` : `Sunset on ${day(light.sunsetAt, tz, lang)} at ${clock(light.sunsetAt, tz)}.`];
    const lastArrival = stages.map((stage) => stage.arrivalAt).sort().at(-1);
    if (lastArrival) {
      const margin = (Date.parse(light.sunsetAt) - Date.parse(lastArrival)) / 60_000;
      const span = duration(margin, lang);
      sentences.push(de
        ? `Die letzte Ankunft an diesem Tag ist um ${clock(lastArrival, tz)}, ${span} ${margin >= 0 ? 'vor' : 'nach'} Sonnenuntergang.`
        : `The last arrival that day is at ${clock(lastArrival, tz)}, ${span} ${margin >= 0 ? 'before' : 'after'} sunset.`);
    }
    const firstStart = starts.map((stage) => stage.departureAt).sort()[0];
    if (firstStart && Date.parse(firstStart) < Date.parse(light.sunriseAt)) {
      sentences.push(de ? `Der Start um ${clock(firstStart, tz)} liegt vor Sonnenaufgang um ${clock(light.sunriseAt, tz)}.` : `The start at ${clock(firstStart, tz)} is before sunrise at ${clock(light.sunriseAt, tz)}.`);
    }
    if (light.civilDuskAt) sentences.push(de ? `Die bürgerliche Dämmerung endet um ${clock(light.civilDuskAt, tz)}.` : `Civil dusk ends at ${clock(light.civilDuskAt, tz)}.`);
    add('daylight', sentences.join(' '), [light.evidenceId], true);
  }

  // --- huts, shelters and stops; opening only as the source states it
  const pois = [...(tour.pois ?? [])].sort((a, b) => (stageNo.get(a.stageId)! - stageNo.get(b.stageId)!) || a.distanceM - b.distanceM);
  for (const poi of pois.filter((p) => p.kind === 'hut' || p.kind === 'shelter').slice(0, LIMITS.huts)) {
    const kind = poi.kind === 'hut' ? (de ? 'Hütte' : 'Hut') : de ? 'Unterstand' : 'Shelter';
    const name = poi.name ?? (de ? 'ohne Namen' : 'unnamed');
    const off = poi.offRouteM >= 50 ? (de ? `, ${metres(Math.round(poi.offRouteM / 10) * 10)} neben der Route` : `, ${metres(Math.round(poi.offRouteM / 10) * 10)} off the route`) : '';
    const hours = poi.details?.openingHours;
    const opening = hours ? (de ? `Öffnungszeiten laut Quelle: ${hours}` : `opening hours per source: ${hours}`) : de ? 'Öffnungszeiten unbekannt' : 'opening hours unknown';
    const seasonal = poi.details?.seasonal ? (de ? ', laut Quelle nur saisonal geöffnet' : ', seasonal according to the source') : '';
    add('hut', `${kind}: ${name} ${de ? 'an' : 'on'} ${at(lang, stageNo.get(poi.stageId)!)} ${de ? 'bei' : 'at'} ${along(lang, poi.distanceM)}${off}, ${opening}${seasonal}.`, [poi.evidenceId]);
  }
  for (const stop of tour.food.filter((entry) => entry.type === 'stop').slice(0, LIMITS.stops)) {
    if (stop.type !== 'stop') continue;
    const kind = { water: de ? 'Wasser' : 'Water', meal: de ? 'Einkehr' : 'Food', shop: de ? 'Laden' : 'Shop' }[stop.kind];
    const availability = { available: de ? 'verfügbar' : 'available', unavailable: de ? 'nicht verfügbar' : 'not available', unknown: de ? 'Verfügbarkeit unbekannt' : 'availability unknown' }[stop.availability];
    add('stop', `${kind}: ${stop.label} ${de ? 'an' : 'on'} ${at(lang, stageNo.get(stop.stageId)!)} ${de ? 'bei' : 'at'} ${along(lang, stop.distanceM)}, ${availability}.`, [stop.evidenceId]);
  }

  // --- public transport: places only; timetables are not part of the tour
  for (const poi of pois.filter((p) => p.kind === 'transport').slice(0, LIMITS.transport)) {
    add('transport', de
      ? `Haltestelle: ${poi.name ?? 'ohne Namen'} an ${at(lang, stageNo.get(poi.stageId)!)} bei ${along(lang, poi.distanceM)}.`
      : `Stop: ${poi.name ?? 'unnamed'} on ${at(lang, stageNo.get(poi.stageId)!)} at ${along(lang, poi.distanceM)}.`, [poi.evidenceId]);
  }
  add('transport', de ? 'Fahrpläne und letzte Verbindungen sind in dieser Tour nicht gespeichert.' : 'Timetables and last connections are not stored with this tour.', [], true);

  // --- avalanche bulletin
  for (const source of ofKind('avalanche_bulletin').filter(isEvidenceAvailable)) {
    add('bulletin', de
      ? `Lawinenbulletin von ${source.provider.name}, ausgegeben ${when(source.issuedAt, tz, lang)}${source.valid.until ? `, gültig bis ${when(source.valid.until, tz, lang)}` : ''}.`
      : `Avalanche bulletin from ${source.provider.name}, issued ${when(source.issuedAt, tz, lang)}${source.valid.until ? `, valid until ${when(source.valid.until, tz, lang)}` : ''}.`,
    [source.id], true);
  }
  const regional = options.bulletin;
  if (regional?.status === 'ok') {
    for (const entry of regional.stages.slice(0, LIMITS.regional)) {
      const number = stageNo.get(entry.id);
      if (number === undefined) continue;
      add('bulletin', de
        ? `Regionale Lawinengefahr laut ${regional.providerName}: Stufe ${entry.maxLevel} von 5 auf ${at(lang, number)}, gültig bis ${when(entry.validUntil, tz, lang)}. Die lokale Hanglage kann abweichen.`
        : `Regional avalanche danger from ${regional.providerName}: level ${entry.maxLevel} of 5 on ${at(lang, number)}, valid until ${when(entry.validUntil, tz, lang)}. Local slopes can differ.`,
      [REGIONAL_BULLETIN_SOURCE], true);
    }
  } else if (regional?.status === 'unavailable') {
    add('gap', de ? `Der regionale Lawinenwarndienst ${regional.providerName} war beim Abruf nicht erreichbar.` : `The regional avalanche service ${regional.providerName} could not be reached.`, [REGIONAL_BULLETIN_SOURCE], true);
  } else if (regional?.status === 'not_checked') {
    add('gap', de ? 'Für diese Etappen und Zeiten lag keine regionale Lawinenmeldung vor.' : 'No regional avalanche report matched these stages and times.', [REGIONAL_BULLETIN_SOURCE], true);
  }

  // --- gaps: missing or stale sources and stretches that could not be judged
  // Sources missing for the same reason, such as several models beyond their horizon, share one statement.
  const missing = new Map<string, Evidence[]>();
  for (const source of tour.evidence) {
    if (isEvidenceAvailable(source)) continue;
    const key = `${source.kind}\u0000${source.detail}`;
    missing.set(key, [...(missing.get(key) ?? []), source]);
  }
  for (const group of missing.values()) {
    const [head] = group as [Evidence & { detail: string }];
    const quiet = group.every((source) => source.kind === 'avalanche_bulletin' && source.status === 'unsupported_region') && !tour.winter;
    const providers = [...new Set(group.map((source) => source.provider.name))];
    const names = group.length === 1 ? sourceName(head) : `${group.map((source) => source.model?.name ?? source.provider.name).join(', ')} (${providers.join(', ')})`;
    add('gap', `${de ? 'Nicht geprüft' : 'Not checked'}: ${KIND[head.kind]![lang]}, ${names}. ${quote(lang, head.detail)}`, group.map(({ id }) => id), !quiet);
  }
  for (const source of tour.evidence) {
    const status = evidenceStatusAt(source, now);
    if (isEvidenceAvailable(source) && status === 'stale') {
      add('gap', de
        ? `Veraltet: ${KIND[source.kind]![lang]}, ${sourceName(source)}${source.valid.until ? `, gültig bis ${when(source.valid.until, tz, lang)}` : ''}.`
        : `Out of date: ${KIND[source.kind]![lang]}, ${sourceName(source)}${source.valid.until ? `, valid until ${when(source.valid.until, tz, lang)}` : ''}.`,
      [source.id], true);
    }
  }
  tour.unassessed.slice(0, LIMITS.unassessed).forEach((entry) => {
    const categories = entry.categories.map((category) => CATEGORY[category][lang]).join(', ');
    add('gap', de
      ? `Nicht beurteilt auf ${at(lang, stageNo.get(entry.stageId)!)}, ${along(lang, entry.fromM)} bis ${decimal(entry.toM / 1000, lang)}: ${categories}. ${entry.reason}`
      : `Not assessed on ${at(lang, stageNo.get(entry.stageId)!)}, ${along(lang, entry.fromM)} to ${decimal(entry.toM / 1000, lang)}: ${categories}. ${quote(lang, entry.reason)}`,
    [entry.evidenceId], true);
  });
  if (tour.unassessed.length > LIMITS.unassessed) {
    const more = tour.unassessed.length - LIMITS.unassessed;
    add('gap', de ? `Dazu ${more} weitere nicht beurteilte Abschnitte.` : `${more} more stretches were not assessed.`, [], true);
  }

  // Ids of every evidence a fact rests on must exist; unknown ones are dropped.
  for (const fact of facts) fact.sourceIds = fact.sourceIds.filter((id) => id === REGIONAL_BULLETIN_SOURCE || evidence.has(id));
  return facts;
}

/** Sources the facts rest on, with their status at `now` and their times. */
export function briefingSources(tour: Tour, facts: readonly BriefingFact[], now: string, bulletin?: BulletinSummary): BriefingSource[] {
  const used = new Set(facts.flatMap((fact) => fact.sourceIds));
  const sources: BriefingSource[] = tour.evidence.filter((entry) => used.has(entry.id)).map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    provider: entry.provider.name,
    model: entry.model?.name ?? null,
    status: evidenceStatusAt(entry, now),
    issuedAt: entry.issuedAt,
    checkedAt: entry.checkedAt,
    validUntil: entry.valid?.until ?? null,
    synthetic: entry.synthetic,
  }));
  if (bulletin && used.has(REGIONAL_BULLETIN_SOURCE)) {
    const until = bulletin.stages.map((stage) => stage.validUntil).sort().at(-1) ?? null;
    sources.push({
      id: REGIONAL_BULLETIN_SOURCE,
      kind: 'avalanche_bulletin',
      provider: bulletin.providerName,
      model: null,
      status: bulletin.status === 'ok' ? (until !== null && Date.parse(until) < Date.parse(now) ? 'stale' : 'ok') : bulletin.status,
      issuedAt: bulletin.stages.map((stage) => stage.validFrom).sort()[0] ?? null,
      checkedAt: bulletin.checkedAt,
      validUntil: until,
      synthetic: false,
      ...(bulletin.sourceUrl ? { url: bulletin.sourceUrl } : {}),
    });
  }
  return sources;
}
