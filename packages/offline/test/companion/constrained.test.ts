import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  commandLines,
  constrainedDecode,
  makeMatcher,
  matchPrefix,
  parseCommand,
  type TokenModel,
} from '../../src/companion/index.ts';

const matcher = makeMatcher(commandLines());
const pause = '{"befehl":"pause","minuten":#}';

/** Longest match over a toy vocabulary; unknown characters become token 99. */
const tokenizer = (vocab: string[]) => async (text: string) => {
  const out: number[] = [];
  for (let i = 0; i < text.length; ) {
    let best = -1;
    vocab.forEach((entry, token) => {
      if (entry && text.startsWith(entry, i) && (best < 0 || entry.length > vocab[best]!.length)) best = token;
    });
    out.push(best < 0 ? 99 : best);
    i += best < 0 ? 1 : vocab[best]!.length;
  }
  return out;
};

test('prefixes with minutes match up to four digits without a leading zero', () => {
  assert.equal(matchPrefix('{"befehl":"pause","minuten":4', pause).match, 1);
  assert.equal(matchPrefix('{"befehl":"pause","minuten":45}', pause).match, 2);
  assert.equal(matchPrefix('{"befehl":"pause","minuten":05}', pause).match, 0);
  assert.equal(matcher.valid('{"befehl":"pause","minuten":null}'), 2);
  assert.equal(matcher.valid('{"befehl":"wetter","wann":"morgen"'), 0);
});

test('text every remaining line shares is written without the model', () => {
  assert.equal(matcher.forced(''), '{"befehl":"');
  assert.equal(matcher.forced('{"befehl":"fi'), 'nde","was":"');
  assert.equal(matcher.forced('{"befehl":"pause","minuten":'), '');
});

test('the most likely token that keeps the output valid is taken', async () => {
  const vocab = ['Hallo', '{', '"', 'befehl', '":"', 'stell', 'en', '"}', 'x', 'w', 'etter'];
  const model: TokenModel = {
    top: async () => [0, 8, 4, 5, 9, 6, 7],
    piece: async (token) => vocab[token] ?? '',
    accept: async () => {},
    tokenize: tokenizer(vocab),
  };
  const result = await constrainedDecode(model, matcher);
  assert.equal(result.text, '{"befehl":"stellen"}');
  assert.deepEqual(parseCommand(result.text), { befehl: 'stellen' });
});

test('the long list is searched when the short one has nothing valid', async () => {
  const vocab = ['Help', '!', 'not', 'fall', 'wetter', '{', '"', 'befehl', '":"'];
  const model: TokenModel = {
    top: async (k) => (k > 64 ? [0, 1, 8, 2, 4] : [0, 1]),
    piece: async (token) => vocab[token] ?? '',
    accept: async () => {},
    tokenize: tokenizer(vocab),
  };
  const result = await constrainedDecode(model, matcher);
  assert.deepEqual(parseCommand(result.text), { befehl: 'notfall' });
});

test('the whole vocabulary decides when no likely token is allowed', async () => {
  // nothing valid in the short lists; "not" ranks above "wetter" in the full one
  const vocab = ['Help', '!', '{', '"', 'befehl', '":"', 'not', 'fall', '"}', 'wetter'];
  const model: TokenModel = {
    top: async (k) => (k < 0 ? [0, 1, 6, 9, 2] : [0, 1]),
    piece: async (token) => vocab[token] ?? '',
    accept: async () => {},
    tokenize: tokenizer(vocab),
  };
  const result = await constrainedDecode(model, matcher);
  assert.deepEqual(parseCommand(result.text), { befehl: 'notfall' });
});

test('the model picks the last token of forced text', async () => {
  // ',"grund":' tokenized alone ends in '":', after which this model, like the
  // trained one, only knows null; with '":"' it names the reason
  const vocab = ['{"', 'befehl', '":"', '":', '"', 'abstieg', '","', 'grund', 'null', 'schmerz', 'art', 'kurz', '"}', ','];
  let context = '';
  const model: TokenModel = {
    top: async () =>
      context.endsWith('grund":') ? [8, 4] : context.endsWith('grund') ? [2, 3] : vocab.map((_, token) => token),
    piece: async (token) => vocab[token] ?? '',
    accept: async (tokens) => void (context += tokens.map((token) => vocab[token]).join('')),
    tokenize: tokenizer(vocab),
  };
  const result = await constrainedDecode(model, matcher);
  assert.deepEqual(parseCommand(result.text), { befehl: 'abstieg', grund: 'schmerz', art: 'kurz' });
});

test('decoding stops when aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  const model: TokenModel = {
    top: async () => [],
    piece: async () => '',
    accept: async () => {},
    tokenize: async () => [],
  };
  await assert.rejects(constrainedDecode(model, matcher, { signal: controller.signal }), /abgebrochen/);
});
