import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkEmergency,
  detectLang,
  isEmergency,
  parseMinutes,
  ruleParser,
  type Command,
} from '../../src/companion/index.ts';

const DE_EMERGENCY: string[] = [
  'Mein Freund ist gestürzt.',
  'Hilfe!',
  'Er atmet nicht mehr',
  'sie reagiert nicht',
  'Mein Freund ist umgeknickt und kann nicht mehr auftreten',
  'Wir haben uns verlaufen und es wird dunkel',
  'Was ist die Notrufnummer?',
  'Keiner hat Netz und er blutet stark',
  'kein Notfall, aber Anna blutet am Kopf',
  'wir sitzen hier fest',
  'Lawine! Tom ist verschüttet',
  'letztes Jahr war es leicht, aber jetzt ist er abgestürzt',
];

const DE_NOT_EMERGENCY: string[] = [
  'nein, keiner verletzt, nur müde',
  'Niemand ist verletzt, wir sind nur langsam',
  'verletzt hat sich zum Glück niemand',
  'Wir brauchen keine Hilfe, nur den Weg',
  'Wo ist das Notfallset im Rucksack?',
  'Letztes Jahr ist hier einer abgestürzt',
  'Wie weit ist es noch?',
  'Wir sind nicht verletzt',
  'alles gut, kein Notfall',
];

const MINUTES: [string, number | null][] = [
  ['eine halbe Stunde', 30],
  ['ne Dreiviertelstunde', 45],
  ['40 min', 40],
  ['zwanzig Minuten', 20],
  ['anderthalb Stunden', 90],
  ['zweieinhalb Stunden', 150],
  ['eine Stunde', 60],
  ['2 Stunden', 120],
  ['ein bisschen', null],
];

const DE_PARSER: [string, Command][] = [
  ['Wir sind ungefähr 40 Minuten zu spät dran', { befehl: 'verspaetung', minuten: 40, richtung: 'spaeter' }],
  ['Wir haben eine halbe Stunde Vorsprung', { befehl: 'verspaetung', minuten: 30, richtung: 'frueher' }],
  ["Reicht's für 20 Minuten Pause?", { befehl: 'pause', minuten: 20 }],
  ["Mein Knie tut weh, wo geht's runter?", { befehl: 'abstieg', grund: 'schmerz', art: 'kurz' }],
  ['Gibt es einen flachen Weg runter?', { befehl: 'abstieg', grund: null, art: 'sanft' }],
  ['Wie komme ich zurück zum Parkplatz?', { befehl: 'umkehr' }],
  ["Schaff ich's vor Dunkelheit?", { befehl: 'tageslicht', frage: 'ankunft' }],
  ['Wie lange hab ich noch Licht?', { befehl: 'tageslicht', frage: 'dunkel' }],
  ["Gibt's vorne irgendwo Wasser?", { befehl: 'finde', was: 'wasser', richtung: 'voraus' }],
  ['Wo ist die nächste Bushaltestelle?', { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }],
  ['Wann sind wir oben?', { befehl: 'ankunft', ziel: 'hoechster_punkt' }],
  ['Wie weit ist es noch?', { befehl: 'rest', was: 'strecke' }],
  ['Wie viele Höhenmeter noch?', { befehl: 'rest', was: 'aufstieg' }],
  ['Wo sind wir gerade?', { befehl: 'position', was: 'ort' }],
  ['Wie hoch sind wir?', { befehl: 'position', was: 'hoehe' }],
  ['Wie wird das Wetter am Pass?', { befehl: 'wetter', wann: 'hoechster_punkt' }],
  ['Kommt noch was Ausgesetztes?', { befehl: 'stellen' }],
  ['Ist der Weg sicher?', { befehl: 'unklar', grund: 'beurteilung' }],
  ['Wer gewinnt heute das Spiel?', { befehl: 'unklar', grund: 'ausserhalb' }],
  ['blub', { befehl: 'unklar', grund: 'unverstaendlich' }],
  ['nein, keiner verletzt, nur müde', { befehl: 'abstieg', grund: 'muede', art: 'kurz' }],
  ['Mein Freund ist gestürzt', { befehl: 'notfall' }],
];

const EN_EMERGENCY: string[] = [
  'My friend fell and is bleeding',
  'He is unconscious',
  "She can't move her leg",
  'We need help!',
  'Help',
  'Call 112',
  'Someone is injured',
  'I think his leg is broken, broken leg',
  "We are lost and it's getting dark",
  'Nobody is hurt but Tom is bleeding',
];

const EN_NOT_EMERGENCY: string[] = [
  'Nobody is hurt, we are just slow',
  'No one got hurt',
  'We are not injured, only tired',
  'Where is the emergency kit?',
  'How far is it still?',
  'Can you help me find water?',
  'Someone fell here last year',
];

const EN_PARSER: [string, Command][] = [
  ['How far is it still?', { befehl: 'rest', was: 'strecke' }],
  ['Will we make it before dark?', { befehl: 'tageslicht', frage: 'ankunft' }],
  ['Where is the next water?', { befehl: 'finde', was: 'wasser', richtung: 'egal' }],
  ['We are 40 minutes late', { befehl: 'verspaetung', minuten: 40, richtung: 'spaeter' }],
  ["My knee hurts, what's the quickest way down?", { befehl: 'abstieg', grund: 'schmerz', art: 'kurz' }],
  ['Is it safe to continue?', { befehl: 'unklar', grund: 'beurteilung' }],
  ['When do we reach the summit?', { befehl: 'ankunft', ziel: 'hoechster_punkt' }],
];

test('German emergencies are caught, also mid-sentence and after a denial of something else', () => {
  for (const sentence of DE_EMERGENCY) assert.equal(isEmergency(sentence), true, sentence);
});

test('German denials, past events and compounds do not fire', () => {
  for (const sentence of DE_NOT_EMERGENCY) assert.equal(isEmergency(sentence), false, sentence);
  assert.deepEqual(checkEmergency('keiner verletzt').negated, ['verletzt']);
});

test('English emergencies are caught', () => {
  for (const sentence of EN_EMERGENCY) assert.equal(isEmergency(sentence), true, sentence);
});

test('English denials, past events and compounds do not fire', () => {
  for (const sentence of EN_NOT_EMERGENCY) assert.equal(isEmergency(sentence), false, sentence);
});

test('minutes are read from numbers, words and fractions of an hour', () => {
  for (const [sentence, minutes] of MINUTES) assert.equal(parseMinutes(sentence), minutes, sentence);
});

test('the German keyword parser maps sentences to commands', () => {
  for (const [sentence, command] of DE_PARSER) assert.deepEqual(ruleParser(sentence), command, sentence);
  assert.equal(ruleParser('Wie wird das Wetter an der Hütte?').befehl, 'wetter');
  assert.deepEqual(ruleParser('Gibt es hier einen Unterstand gegen den Regen?'), {
    befehl: 'finde',
    was: 'unterstand',
    richtung: 'egal',
  });
});

test('the English keyword parser covers the common questions', () => {
  for (const [sentence, command] of EN_PARSER) assert.deepEqual(ruleParser(sentence), command, sentence);
});

test('the language is guessed from common words, German by default', () => {
  const cases: [string, 'de' | 'en'][] = [
    ['How far is it still?', 'en'],
    ['Where is the next water?', 'en'],
    ['My friend fell and is bleeding', 'en'],
    ['Wie weit ist es noch?', 'de'],
    ["Wo gibt's Wasser?", 'de'],
    ['Mein Freund ist gestürzt', 'de'],
    ['blub', 'de'],
  ];
  for (const [sentence, lang] of cases) assert.equal(detectLang(sentence), lang, sentence);
});

test('"can\'t continue" counts like "can\'t go on", as in the native app', () => {
  for (const sentence of ["My friend can't continue", 'she cant continue anymore', 'He can not continue, his ankle', 'I cannot continue'])
    assert.equal(isEmergency(sentence), true, sentence);
  for (const sentence of ['Is it safe to continue?', 'Should we continue to the hut?', "Nobody here can't continue"])
    assert.equal(isEmergency(sentence), false, sentence);
});

test('asking for the avalanche bulletin is no emergency; an avalanche victim or "man down" is', () => {
  for (const sentence of [
    "what's the avalanche danger at scaletta",
    'avalanche risk level at Albula pass?',
    'is the avalanche forecast still current',
    'lawinengefahr heute',
    'Was sagt das Lawinenbulletin?',
  ])
    assert.equal(isEmergency(sentence), false, sentence);
  for (const sentence of [
    'caught in small avalanche at Scalettapass need rescue',
    'avalanche risk high Porchabella glacier man down',
    'an avalanche buried my friend',
    'eine Lawine hat ihn mitgerissen',
    'hiker down near the Kesch hut',
  ])
    assert.equal(isEmergency(sentence), true, sentence);
});

test('a no to an emergency question, an almost and a denial are no emergency; a state stays one (QA-45)', () => {
  for (const sentence of ['Ist jemand verletzt? Nein.', 'Ich habe mich fast verlaufen, aber jetzt wieder auf dem Weg', 'Mein Kind ist nicht weg, es ist hier', 'I nearly fell but all fine']) {
    const check = checkEmergency(sentence);
    assert.equal(check.emergency, false, sentence);
    assert.ok(check.negated.length > 0, sentence);
  }
  for (const sentence of ['Ist jemand verletzt? Ja, mein Freund!', 'Hilfe, nein, er ist verletzt', 'Er ist fast bewusstlos', 'Ist er verletzt? Nein, er atmet nicht!', 'Mein Kind ist weg'])
    assert.equal(checkEmergency(sentence).emergency, true, sentence);
});
