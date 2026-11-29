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
}

/**
 * How well the sentence names this label: the share of its distinctive words
 * mentioned (the first six letters suffice: "Albula pass"), 0 when none is.
 */
function mentions(sentence: string, label: string): number {
  const said = fold(sentence).replace(/[-']/g, '');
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
  const place = best(
    sentence,
    extras.places.filter((entry) => entry.kind === 'pass' || entry.kind === 'hut'),
  );
  return place ? { kind: place.kind as NamedPlace['kind'], label: place.label } : null;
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
): { command: Command; target: string | null } {
  // "is that Piz Kesch": the landmark named in a peak question
  if (command.befehl === 'position' && command.was === 'gipfel') return { command, target: namedLandmark(sentence, extras) };
  const named = namedPlace(sentence, extras);
  const asksArrival =
    command.befehl === 'ankunft' || (command.befehl === 'rest' && (command.was === 'strecke' || command.was === 'zeit'));
  if (named && asksArrival)
    return { command: { befehl: 'ankunft', ziel: named.kind === 'pass' ? 'hoechster_punkt' : 'huette' }, target: named.label };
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
