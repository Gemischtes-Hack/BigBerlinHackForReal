import type { Command } from './command.ts';
import type { TourExtras } from './extras.ts';

// Places named in the question. The model maps "When are we at Fuorcla Pischa?"
// to an arrival but cannot know whether Pischa is a pass or a hut, or which one
// is meant; the saved tour knows its own names.

/** Parts of names that do not tell places apart. */
const GENERIC = new Set(['fuorcla', 'chamanna', 'hutte', 'huette', 'winterraum', 'berggasthaus', 'bahnhof', 'schutzhutte']);

const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface NamedPlace {
  kind: 'pass' | 'hut';
  label: string;
  /** Not on this stage but on the next one. */
  later?: boolean;
  /** On a stage after the next one (1-based). */
  stage?: number;
}

/** "where is …": asked about a saved place, the way there answers it. */
const WHERE = /\b(where|wo|wohin)\b/i;

/** "how far", "when", "how many metres": the question asks for the way to a place. */
const TOWARDS =
  /\b(how far|how long|how much further|how many|when|far|distance|wie weit|wie lange|wie viele?|wann|entfernung|bis)\b/i;

/**
 * How well the sentence names this label: the share of its distinctive words
 * mentioned (the first six letters suffice: "Albula pass"), 0 when none is.
 */
function mentions(sentence: string, label: string): number {
  // "d'Es-cha": the elision splits like the label does, the hyphen joins
  const said = fold(sentence).replace(/['’]/g, ' ').replace(/-/g, '');
  const words = fold(label)
    .split(/[\s,()/']+/)
    .map((word) => word.replace(/[^\p{L}]/gu, ''))
    .filter((word) => word.length >= 5 && !GENERIC.has(word));
  if (!words.length) return 0;
  return words.filter((word) => new RegExp(`(^|[^\\p{L}])${word.slice(0, 6)}`, 'u').test(said)).length / words.length;
}

/** The best-named label among candidates ("Piz Kesch" over "Kesch Pitschen" for "is that Piz Kesch"). */
function best<T extends { label: string }>(sentence: string, items: readonly T[]): T | null {
  let found: { item: T; score: number } | null = null;
  for (const item of items) {
    const score = mentions(sentence, item.label);
    if (score > 0 && (!found || score > found.score)) found = { item, score };
  }
  return found?.item ?? null;
}

/** The saved pass or hut the sentence names. */
export function namedPlace(sentence: string, extras: TourExtras): NamedPlace | null {
  const pick = (from: TourExtras) => best(sentence, from.places.filter((entry) => entry.kind === 'pass' || entry.kind === 'hut'));
  const place = pick(extras);
  if (place) return { kind: place.kind as NamedPlace['kind'], label: place.label };
  // a place of tomorrow's stage is named, not silently swapped for today's hut
  const later = extras.nextStage ? pick(extras.nextStage.extras) : null;
  if (later) return { kind: later.kind as NamedPlace['kind'], label: later.label, later: true };
  const far = best(sentence, (extras.laterPlaces ?? []).filter((entry) => entry.kind !== 'transit_stop'));
  return far ? { kind: far.kind as NamedPlace['kind'], label: far.label, stage: far.stage } : null;
}

/** The saved stop the sentence names ("the last train from Preda"), on this stage or a later one. */
const TRAIN = /\b(train|trains|rail|railway|station|zug|z[uü]ge|bahn|bahnhof)\b/i;
const STATION = /bahnhof|station|\bbhf\b/i;

export function namedStop(sentence: string, extras: TourExtras): { label: string; later?: boolean; stage?: number } | null {
  // asked for a train, a station of that name comes before a bus stop of it
  const rail = TRAIN.test(sentence);
  const order = <T extends { label: string }>(items: T[]) =>
    rail ? [...items].sort((a, b) => Number(STATION.test(b.label)) - Number(STATION.test(a.label))) : items;
  const stops = (from: TourExtras) => order(from.places.filter((entry) => entry.kind === 'transit_stop'));
  const here = best(sentence, stops(extras));
  if (here) return { label: here.label };
  const next = extras.nextStage ? best(sentence, stops(extras.nextStage.extras)) : null;
  if (next) return { label: next.label, later: true };
  const far = best(sentence, order((extras.laterPlaces ?? []).filter((entry) => entry.kind === 'transit_stop')));
  return far ? { label: far.label, stage: far.stage } : null;
}

/** The peak, lake or glacier the sentence names. */
export function namedLandmark(sentence: string, extras: TourExtras): string | null {
  return best(sentence, extras.landmarks ?? [])?.label ?? null;
}

/** "Is the hut open", "dinner at the hut", "pay by card": a hut question the model may file as out of scope. */
const HUT_WORD = /\b(hut|huts|hutte|huette|hütte|chamanna|winter ?room|winterraum)\b/i;
const HUT_FACT =
  /\b(open|offen|dinner|abendessen|breakfast|frühstück|fruehstueck|pay|card|karte|twint|cash|bar|phone|telefon|anrufen|book|reserv\w*|dog|dogs|hund|hunde|shower|dusche|charg\w*|laden|liner|schlafsack)\b/i;

const WINTER_ROOM = /winter ?room|winterraum/i;

/**
 * The command with a named place applied: an arrival goes to the named pass or
 * hut, a question about a winter room to the next (or named) hut. Anything
 * else, and every emergency, stays as understood.
 */
export function withNamedPlace(
  command: Command,
  sentence: string,
  extras: TourExtras,
): { command: Command; target: string | null; later?: boolean; stage?: number } {
  // "is that Piz Kesch": the landmark named in a peak question
  if (command.befehl === 'position' && command.was === 'gipfel') return { command, target: namedLandmark(sentence, extras) };
  // "the last train from Preda": the stop named, wherever on the trek it is
  if (command.befehl === 'finde' && command.was === 'haltestelle') {
    const stop = namedStop(sentence, extras);
    if (stop)
      return {
        command,
        target: stop.label,
        ...(stop.later ? { later: true } : {}),
        ...(stop.stage ? { stage: stop.stage } : {}),
      };
  }
  const named = namedPlace(sentence, extras);
  // "Wo ist der Scalettapass?", "when r we at the chamanna digl kesch": a saved place named, the question not read
  const unread =
    (command.befehl === 'unklar' && command.grund !== 'beurteilung') ||
    // "where is the pass" read as "where are we": only a sentence that starts by asking where the place is
    (command.befehl === 'position' && command.was === 'ort' && /^\W*(wo (ist|liegt)|where('s| is))\b/i.test(sentence));
  const asksArrival =
    (named !== null && unread && (TOWARDS.test(sentence) || WHERE.test(sentence))) ||
    command.befehl === 'ankunft' ||
    (command.befehl === 'rest' && (command.was === 'strecke' || command.was === 'zeit' || (named?.later === true && command.was === 'aufstieg'))) ||
    // "how far to the Kesch hut": the way to a hut, not the list of huts nearby
    (command.befehl === 'finde' && command.was === 'huette' && TOWARDS.test(sentence));
  if (named && asksArrival)
    return {
      command: { befehl: 'ankunft', ziel: named.kind === 'pass' ? 'hoechster_punkt' : 'huette' },
      target: named.label,
      ...(named.later ? { later: true } : {}),
      ...(named.stage ? { stage: named.stage } : {}),
    };
  if (asksArrival && command.befehl === 'finde') return { command: { befehl: 'ankunft', ziel: 'huette' }, target: null };
  const aboutRoom =
    WINTER_ROOM.test(sentence) &&
    ((command.befehl === 'unklar' && command.grund !== 'beurteilung') ||
      command.befehl === 'ankunft' ||
      (command.befehl === 'finde' && command.was === 'huette'));
  if (aboutRoom) return { command: { befehl: 'ankunft', ziel: 'huette' }, target: named?.kind === 'hut' ? named.label : null };
  const hutFact =
    command.befehl === 'unklar' && command.grund !== 'beurteilung' && HUT_WORD.test(sentence) && HUT_FACT.test(sentence);
  if (hutFact) return { command: { befehl: 'ankunft', ziel: 'huette' }, target: named?.kind === 'hut' ? named.label : null };
  return { command, target: null };
}
