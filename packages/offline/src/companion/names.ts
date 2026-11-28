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

/** The saved pass or hut whose distinctive name the sentence mentions (its first six letters suffice: "Albula pass"). */
export function namedPlace(sentence: string, extras: TourExtras): NamedPlace | null {
  const said = fold(sentence).replace(/[-']/g, '');
  for (const place of extras.places) {
    if (place.kind !== 'pass' && place.kind !== 'hut') continue;
    const words = fold(place.label)
      .split(/[\s,()/']+/)
      .map((word) => word.replace(/[^\p{L}]/gu, ''))
      .filter((word) => word.length >= 5 && !GENERIC.has(word));
    if (words.some((word) => new RegExp(`(^|[^\\p{L}])${word.slice(0, 6)}`, 'u').test(said)))
      return { kind: place.kind, label: place.label };
  }
  return null;
}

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
  return { command, target: null };
}
