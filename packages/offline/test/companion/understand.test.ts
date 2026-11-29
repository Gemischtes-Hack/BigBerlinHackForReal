import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeError, LoadTimeoutError, understand, withTimeout, type Engine } from '../../src/companion/index.ts';

const fake = (text: string | Error, delayMs = 0): Engine => ({
  ready: () => true,
  generate: (_sentence, signal) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => (text instanceof Error ? reject(text) : resolve({ text, prefillMs: 3 })), delayMs);
      signal.addEventListener('abort', () => clearTimeout(timer));
    }),
});

const water = '{"befehl":"finde","was":"wasser","richtung":"egal"}';

test('a valid model command is used', async () => {
  const result = await understand("Wo gibt's Wasser?", fake(water), { timeoutMs: 500 });
  assert.equal(result.source, 'modell');
  assert.deepEqual(result.command, { befehl: 'finde', was: 'wasser', richtung: 'egal' });
  assert.equal(result.ms.prefill, 3);
});

test('emergency rules override the model in German and English', async () => {
  for (const sentence of ['Mein Freund ist abgestürzt, wo ist Wasser?', 'My friend fell, where is water?']) {
    const result = await understand(sentence, fake(water), { timeoutMs: 500 });
    assert.deepEqual(result.command, { befehl: 'notfall' }, sentence);
    assert.deepEqual(result.overridden, { befehl: 'finde', was: 'wasser', richtung: 'egal' });
    assert.match(result.note ?? '', /Notruf geht vor/);
  }
});

test("the model's emergency stands even when the rules see none", async () => {
  const result = await understand('mir is so schwindlig, i kipp glei um', fake('{"befehl":"notfall"}'), {
    timeoutMs: 500,
  });
  assert.equal(result.command.befehl, 'notfall');
});

test("a negated emergency word wins over the model's notfall (QA-36)", async () => {
  for (const sentence of ['wir haben uns nicht verlaufen', 'Niemand ist verletzt, wann sind wir da?', 'no one is hurt, just tired']) {
    const result = await understand(sentence, fake('{"befehl":"notfall"}'), { timeoutMs: 500 });
    assert.notEqual(result.command.befehl, 'notfall', sentence);
    assert.equal(result.source, 'regeln', sentence);
  }
  // a real emergency next to a negation still calls for help
  const fall = await understand('niemand ist verletzt aber er atmet nicht', fake('{"befehl":"notfall"}'), { timeoutMs: 500 });
  assert.equal(fall.command.befehl, 'notfall');
});

test('a denied emergency stays with the model', async () => {
  const result = await understand(
    'nein, keiner verletzt, nur müde',
    fake('{"befehl":"abstieg","grund":"muede","art":"kurz"}'),
    {
      timeoutMs: 500,
    },
  );
  assert.equal(result.command.befehl, 'abstieg');
  assert.deepEqual(result.emergency.negated, ['verletzt']);
});

test('invalid output, errors, timeouts and a missing model fall back to the rules', async () => {
  const invalid = await understand('Wie weit noch?', fake('ich weiss nicht'), { timeoutMs: 500 });
  assert.equal(invalid.source, 'regeln');
  assert.equal(invalid.raw, 'ich weiss nicht');
  assert.match(
    (await understand('Wie weit noch?', fake(new Error('oom')), { timeoutMs: 500 })).note ?? '',
    /fehlgeschlagen/,
  );
  const slow = await understand('Wie weit noch?', fake('{"befehl":"stellen"}', 200), { timeoutMs: 20 });
  assert.equal(slow.source, 'regeln');
  assert.match(slow.note ?? '', /zu langsam/);
  assert.deepEqual(slow.command, { befehl: 'rest', was: 'strecke' });
  assert.equal((await understand('Hilfe', null)).command.befehl, 'notfall');
  const loading: Engine = { ready: () => false, generate: () => Promise.reject(new Error('unused')) };
  assert.match((await understand('Wie weit noch?', loading)).note ?? '', /noch nicht geladen/);
});

test('a hanging load is given up with a German message', async () => {
  let fired = false;
  await assert.rejects(
    withTimeout(new Promise<void>(() => {}), 20, () => (fired = true)),
    LoadTimeoutError,
  );
  assert.equal(fired, true);
  assert.match(describeError(new LoadTimeoutError(60_000)), /nach 60 s nicht geladen/);
  assert.equal(await withTimeout(Promise.resolve(3), 50), 3);
  assert.match(describeError(new Error('RuntimeError: memory access out of bounds')), /Speicher/);
  assert.match(describeError(new TypeError('Failed to fetch')), /nicht geladen/);
});

const unsure = (text: string, worstRank: number): Engine => ({
  ready: () => true,
  generate: async () => ({ text, worstRank }),
});

test('an unsure model the rules disagree with asks to rephrase; agreement or emergencies stand', async () => {
  const doubtful = await understand('Wo gibt es eine Seilbahn?', unsure(water, 40), { timeoutMs: 500 });
  assert.deepEqual(doubtful.command, { befehl: 'unklar', grund: 'unverstaendlich' });
  assert.equal(doubtful.lowConfidence, true);
  assert.deepEqual(doubtful.overridden, { befehl: 'finde', was: 'wasser', richtung: 'egal' });

  const agreed = await understand("Wo gibt's Wasser?", unsure(water, 40), { timeoutMs: 500 });
  assert.deepEqual(agreed.command, { befehl: 'finde', was: 'wasser', richtung: 'egal' });
  assert.equal(agreed.lowConfidence, undefined);

  const sure = await understand('Wo gibt es eine Seilbahn?', unsure(water, 0), { timeoutMs: 500 });
  assert.equal(sure.command.befehl, 'finde');

  const fall = await understand('Er ist abgestürzt', unsure(water, 40), { timeoutMs: 500 });
  assert.deepEqual(fall.command, { befehl: 'notfall' });
});

test('a model that files a schema v2 question as out of scope is bridged by the rules', async () => {
  const outOfScope: Engine = { ready: () => true, generate: async () => ({ text: '{"befehl":"unklar","grund":"ausserhalb"}' }) };
  const signal = await understand('Do we have phone signal here?', outOfScope, { timeoutMs: 500 });
  assert.deepEqual(signal.command, { befehl: 'position', was: 'empfang' });
  assert.equal(signal.source, 'regeln');
  const other = await understand('What is the capital of France?', outOfScope, { timeoutMs: 500 });
  assert.deepEqual(other.command, { befehl: 'unklar', grund: 'ausserhalb' });
});

test('reception, the bulletin, peaks, a storm or fog setting in: the same answer with or without the model', async () => {
  const cases: [string, object][] = [
    ['Lawinengefahr heute?', { befehl: 'wetter', wann: 'lawinen' }],
    ['Gibt es Netz am Sertigpass?', { befehl: 'position', was: 'empfang' }],
    ['Wo ist Piz Kesch?', { befehl: 'position', was: 'gipfel' }],
    ['Es fängt an zu gewittern', { befehl: 'abstieg', grund: 'wetter', art: 'kurz' }],
    ['Nebel kommt auf, was tun?', { befehl: 'position', was: 'ort' }],
  ];
  for (const [sentence, expected] of cases) {
    const withModel = await understand(sentence, fake('{"befehl":"unklar","grund":"beurteilung"}'), { timeoutMs: 500 });
    const without = await understand(sentence, null);
    assert.deepEqual(withModel.command, expected, sentence);
    assert.deepEqual(without.command, expected, sentence);
  }
});

test('weather and lost-person emergencies open the emergency view; a short detour does not', async () => {
  for (const sentence of [
    'My friend was struck by lightning',
    'Blitz eingeschlagen, einer ist verletzt',
    'Caught in a storm and my partner is hypothermic',
    "Whiteout, we don't know where we are",
    'Ive been wandering for hours and recognize nothing',
    'Wir wissen nicht mehr wo wir sind',
    'Ich finde meinen Freund nicht mehr',
    'Mein Kind ist weg',
    'Meine Frau ist verschwunden',
  ]) assert.deepEqual((await understand(sentence, null)).command, { befehl: 'notfall' }, sentence);
  for (const sentence of ['We lost the trail for a moment, found it again', "we're not lost", 'Is lightning a risk on the pass?', 'Wo ist die Gletscherspalte eingezeichnet?', 'Ich finde meine Brille nicht', 'Mein Handy ist weg', 'Unser Hund ist weg'])
    assert.notDeepEqual((await understand(sentence, null)).command, { befehl: 'notfall' }, sentence);
});

test('the last train is asked with or without the model the same way, wherever the stop is', async () => {
  for (const sentence of ['Wann fährt der letzte Zug ab Preda?', 'When is the last train from Preda?']) {
    const withModel = await understand(sentence, fake('{"befehl":"ankunft","ziel":"huette"}'), { timeoutMs: 500 });
    assert.deepEqual(withModel.command, { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, sentence);
  }
});
