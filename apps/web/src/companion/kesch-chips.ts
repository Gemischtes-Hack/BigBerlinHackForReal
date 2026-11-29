// Question chips per Kesch-Trek stage. Each chip was checked with the trained
// model in three phrasings (typed, spoken, short); only chips the model mapped
// right every time are shown (scripts/kesch-model-check.ts).
import type { Command } from '@wander/offline/companion';

export interface Chip {
  label: string;
  /** The chip text first, then a spoken and a short phrasing. */
  phrasings: [string, string, string];
  command: Command;
  /** Other readings that give the same answer here (the stage ends at that hut). */
  also?: Command[];
}

/** Candidates; `CHIPS_BY_STAGE` keeps the ones that passed. */
export const CHIP_CANDIDATES: Record<number, Chip[]> = {
  1: [
    { label: 'How far to the Grialetsch hut?', phrasings: ['How far to the Grialetsch hut?', 'um how far is it still to the hut', 'distance left?'], command: { befehl: 'ankunft', ziel: 'huette' }, also: [{ befehl: 'rest', was: 'strecke' }] },
    { label: 'Will we make it before dark?', phrasings: ['Will we make it before dark?', 'are we gonna get there before it gets dark', 'before dark?'], command: { befehl: 'tageslicht', frage: 'ankunft' } },
    { label: 'Any dangerous spots ahead?', phrasings: ['Any dangerous spots ahead?', 'is there anything dangerous coming up on the way', 'dangerous spots?'], command: { befehl: 'stellen' } },
    { label: 'Where is the nearest train?', phrasings: ['Where is the nearest train?', 'where can we catch a train from here', 'train station?'], command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' } },
  ],
  2: [
    { label: 'How far is it still?', phrasings: ['How far is it still?', 'how much further do we have to go today', 'how far?'], command: { befehl: 'rest', was: 'strecke' } },
    { label: 'When are we at the pass?', phrasings: ['When are we at the pass?', 'when do we get up to the pass', 'pass when?'], command: { befehl: 'ankunft', ziel: 'hoechster_punkt' } },
    { label: 'When do we reach the Kesch hut?', phrasings: ['When do we reach the Kesch hut?', 'what time will we be at the hut tonight', 'arrival at the hut?'], command: { befehl: 'ankunft', ziel: 'huette' } },
    { label: 'Will we make it before dark?', phrasings: ['Will we make it before dark?', 'are we gonna get there before it gets dark', 'before dark?'], command: { befehl: 'tageslicht', frage: 'ankunft' } },
    { label: 'Is there water ahead?', phrasings: ['Is there water ahead?', 'can we fill up our water bottles somewhere ahead', 'water ahead?'], command: { befehl: 'finde', was: 'wasser', richtung: 'voraus' } },
    { label: 'Quickest way down?', phrasings: ['Quickest way down?', 'what is the fastest way to get down from here', 'fastest way down?'], command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
    { label: 'Any dangerous spots ahead?', phrasings: ['Any dangerous spots ahead?', 'is there anything dangerous coming up on the way', 'dangerous spots?'], command: { befehl: 'stellen' } },
    { label: 'Should we turn around?', phrasings: ['Should we turn around?', 'how long would it take us to go back', 'go back?'], command: { befehl: 'umkehr' } },
  ],
  3: [
    { label: 'How far to the Es-cha hut?', phrasings: ['How far to the Es-cha hut?', 'how much further do we have to go today', 'how far?'], command: { befehl: 'ankunft', ziel: 'huette' }, also: [{ befehl: 'rest', was: 'strecke' }] },
    { label: 'When are we at Fuorcla Pischa?', phrasings: ['When are we at Fuorcla Pischa?', 'when do we get up to the pass', 'pass when?'], command: { befehl: 'ankunft', ziel: 'hoechster_punkt' } },
    { label: 'Will we make it before dark?', phrasings: ['Will we make it before dark?', 'are we gonna get there before it gets dark', 'before dark?'], command: { befehl: 'tageslicht', frage: 'ankunft' } },
    { label: 'Quickest way down to a train?', phrasings: ['Quickest way down to a train?', 'what is the fastest way to get down from here', 'fastest way down?'], command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
    { label: 'Any steep parts ahead?', phrasings: ['Any steep parts ahead?', 'is there anything dangerous coming up on the way', 'dangerous spots?'], command: { befehl: 'stellen' } },
    { label: 'Where can we take shelter?', phrasings: ['Where can we take shelter?', 'is there somewhere we can get out of the wind', 'shelter?'], command: { befehl: 'finde', was: 'unterstand', richtung: 'egal' } },
  ],
  4: [
    { label: 'How far to Preda?', phrasings: ['How far to Preda?', 'how much further do we have to go today', 'how far?'], command: { befehl: 'rest', was: 'strecke' } },
    { label: 'When are we at the Albula pass?', phrasings: ['When are we at the Albula pass?', 'when do we get up to the pass', 'pass when?'], command: { befehl: 'ankunft', ziel: 'hoechster_punkt' } },
    { label: 'When do we arrive in Preda?', phrasings: ['When do we arrive in Preda?', 'what time do we get to the end', 'arrival time?'], command: { befehl: 'ankunft', ziel: 'ende' } },
    { label: 'Where is the next train station?', phrasings: ['Where is the next train station?', 'where can we catch a train from here', 'train station?'], command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' } },
    { label: 'Is there water somewhere?', phrasings: ['Is there water somewhere?', 'can we fill up our water bottles somewhere', 'water?'], command: { befehl: 'finde', was: 'wasser', richtung: 'egal' } },
    { label: 'Quickest way down?', phrasings: ['Quickest way down?', 'what is the fastest way to get down from here', 'fastest way down?'], command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
  ],
};

/**
 * Chips the trained model (r11) mapped right in all three phrasings, from
 * scripts/kesch-model-check.ts (29.11.). Dropped: "Should we turn around?" (read
 * as a judgement, and "how long would it take us to go back" as time left) and
 * "Is there water somewhere?" ("can we fill up our water bottles somewhere" was
 * not understood).
 */
const KEPT: Record<number, string[]> = {
  1: ['How far to the Grialetsch hut?', 'Will we make it before dark?', 'Any dangerous spots ahead?', 'Where is the nearest train?'],
  2: [
    'How far is it still?',
    'When are we at the pass?',
    'When do we reach the Kesch hut?',
    'Will we make it before dark?',
    'Is there water ahead?',
    'Quickest way down?',
    'Any dangerous spots ahead?',
  ],
  3: [
    'How far to the Es-cha hut?',
    'When are we at Fuorcla Pischa?',
    'Will we make it before dark?',
    'Quickest way down to a train?',
    'Any steep parts ahead?',
    'Where can we take shelter?',
  ],
  4: ['How far to Preda?', 'When are we at the Albula pass?', 'When do we arrive in Preda?', 'Where is the next train station?', 'Quickest way down?'],
};

/** What the chips say in the app's German UI; tapping one sends its checked command, not the text. */
export const CHIP_DE: Record<string, string> = {
  'Any dangerous spots ahead?': 'Gefährliche Stellen voraus?',
  'Any steep parts ahead?': 'Steile Stellen voraus?',
  'How far is it still?': 'Wie weit ist es noch?',
  'How far to Preda?': 'Wie weit bis Preda?',
  'How far to the Es-cha hut?': 'Wie weit bis zur Es-cha-Hütte?',
  'How far to the Grialetsch hut?': 'Wie weit bis zur Grialetschhütte?',
  'Is there water ahead?': 'Gibt es Wasser voraus?',
  'Quickest way down to a train?': 'Schnellster Abstieg zum Zug?',
  'Quickest way down?': 'Schnellster Abstieg?',
  'When are we at Fuorcla Pischa?': 'Wann sind wir auf der Fuorcla Pischa?',
  'When are we at the Albula pass?': 'Wann sind wir am Albulapass?',
  'When are we at the pass?': 'Wann sind wir am Pass?',
  'When do we arrive in Preda?': 'Wann kommen wir in Preda an?',
  'When do we reach the Kesch hut?': 'Wann sind wir bei der Keschhütte?',
  'Where can we take shelter?': 'Wo können wir uns unterstellen?',
  'Where is the nearest train?': 'Wo ist der nächste Zug?',
  'Where is the next train station?': 'Wo ist der nächste Bahnhof?',
  'Will we make it before dark?': 'Schaffen wir es vor Dunkelheit?',
};

export const CHIPS_BY_STAGE: Record<number, Chip[]> = Object.fromEntries(
  Object.entries(KEPT).map(([stage, labels]) => [
    Number(stage),
    labels.map((label) => CHIP_CANDIDATES[Number(stage)]!.find((chip) => chip.label === label)!),
  ]),
);
