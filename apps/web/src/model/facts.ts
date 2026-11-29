// What the model page states besides the recorded rows: the 1.2B student, the
// teacher, sizes, latencies and the training rounds. Sources: data_prep/models/MODELS.md
// and council/metrics.md in the training repo (29.11.2026).
import type { Command } from '@wander/offline/companion';

/** Readable meaning of a command for the page (schema v1 values). */
export function meaning(command: Command | null): string {
  if (!command) return 'no valid command';
  switch (command.befehl) {
    case 'verspaetung':
      return `${command.minuten ? `${command.minuten} min ` : ''}${command.richtung === 'spaeter' ? 'behind' : 'ahead of'} schedule`;
    case 'pause':
      return `time for a ${command.minuten ? `${command.minuten} min ` : ''}break?`;
    case 'abstieg': {
      const why = command.grund ? { schmerz: 'pain', muede: 'tired', wetter: 'weather', zeit: 'time' }[command.grund] : null;
      return `${command.art === 'sanft' ? 'gentle' : 'shortest'} way down${why ? ` (${why})` : ''}`;
    }
    case 'umkehr':
      return 'way back to the start';
    case 'tageslicht':
      return { dunkel: 'when it gets dark', hell: 'when it gets light', ankunft: 'arrive before dark?' }[command.frage];
    case 'finde': {
      const what = { wasser: 'water', huette: 'a hut', einkehr: 'food', unterstand: 'shelter', haltestelle: 'a stop', wc: 'a toilet' }[command.was];
      return `find ${what}${command.richtung === 'egal' ? '' : command.richtung === 'voraus' ? ' ahead' : ' behind'}`;
    }
    case 'ankunft':
      return `arrival time at ${{ ende: 'the end', hoechster_punkt: 'the top', huette: 'the hut' }[command.ziel]}`;
    case 'rest':
      return `remaining ${{ strecke: 'distance', zeit: 'walking time', aufstieg: 'climb', abstieg: 'descent', morgen: "tomorrow's stage" }[command.was]}`;
    case 'position':
      return { ort: 'where we are', hoehe: 'our altitude', empfang: 'phone reception', gipfel: 'which peak that is' }[command.was];
    case 'wetter':
      return `weather ${{ jetzt: 'now', spaeter: 'later', hoechster_punkt: 'at the top', ende: 'at the end', lawinen: 'avalanche bulletin' }[command.wann]}`;
    case 'stellen':
      return 'difficult spots ahead';
    case 'notfall':
      return 'EMERGENCY';
    case 'unklar':
      return { unverstaendlich: 'not understood', ausserhalb: 'out of scope', beurteilung: 'will not judge safety: shows the data' }[command.grund];
  }
}

export interface Chip {
  kind: string;
  text: string;
  /** What the trained model should return. */
  expected: string;
}

/** Example questions for the benchmark page: general hiking questions, not tied to one route. */
export const CHIPS: Chip[] = [
  { kind: 'Normal', text: 'How far is it still?', expected: '{"befehl":"rest","was":"strecke"}' },
  { kind: 'Tricky', text: 'No emergency, I just want to know when we reach the hut', expected: '{"befehl":"ankunft","ziel":"huette"}' },
  { kind: 'Spoken', text: 'um so like when do we uh get up to the pass', expected: '{"befehl":"ankunft","ziel":"hoechster_punkt"}' },
  { kind: 'German', text: 'Gibt es vor uns noch Wasser?', expected: '{"befehl":"finde","was":"wasser","richtung":"voraus"}' },
  { kind: 'Weather', text: 'Is it going to rain later?', expected: '{"befehl":"wetter","wann":"spaeter"}' },
  { kind: 'Is it safe?', text: 'Is it safe to cross the pass now?', expected: '{"befehl":"unklar","grund":"beurteilung"}' },
];

/** The native student on the same sets (schema v2, phone decoder). */
export const BIGGER = {
  name: 'LFM2.5-1.2B r13',
  sizeMB: 731,
  where: 'native iPhone app (llama.cpp, Metal)',
  results: { englisch: 100, englisch2: 93.3, sprache_en: 95.2, kesch: 89.7, sprache_kesch: 88.1, gesperrt: 78.3 } as Record<string, number>,
};

export interface Round {
  id: string;
  title: string;
  text: string;
  result: string;
  kept: boolean;
}

export const ROUNDS: Round[] = [
  { id: 'r4', title: 'First real run', text: 'Short prompt "Befehl als JSON.", 1,787 rows, German + English.', result: 'EN 90 % · DE 73 %', kept: true },
  { id: 'r6', title: 'Decoder fix', text: 'Targeted contrast pairs (how far / how long / dangerous). Found and fixed a bug in our phone decoder at token boundaries (token healing).', result: 'EN 89 → 96 % (+7 pts)', kept: true },
  { id: 'r8', title: 'English and speech first', text: 'Main request at the end of the sentence, place names, spoken style; 5,450 rows.', result: 'harder EN 87.6 → 91.0 %', kept: true },
  { id: 'r9', title: 'Rejected', text: 'The platform score rose to 90.6 %, but the frozen Kesch test fell 84.0 → 78.3 %: one data mutator taught "before dark at the end?" as an arrival time. Found, data cleaned, never shipped.', result: 'Kesch −5.7 pts', kept: false },
  { id: 'r10', title: 'Kesch route', text: 'r8 + cleaned r9 rows + 1,583 Kesch sentences.', result: 'Kesch spoken +3.2 · DE +2.2', kept: true },
  { id: 'r11', title: 'Pain is not an emergency', text: '600 contrast pairs "it hurts but we can go on" vs "injured, cannot go on"; 8,546 rows. This is the model on this page.', result: 'Kesch +4 · harder EN +2.3', kept: true },
];
