import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand, TASK_DESCRIPTION } from '@wander/offline/companion';
import {
  createWllamaEngine,
  readCompanionConfig,
  type ModelStore,
  type WllamaEngineDeps,
  type WllamaLike,
} from '../../src/companion/index.ts';

const VOCAB = ['{"befehl":"', 'rest', '","was":"', 'strecke', '"}', 'Hallo'];

/** A model that always prefers "Hallo", then the tokens that spell the rest command. */
function fakeWllama(options: { rollBack: boolean; hang?: boolean }) {
  const calls: string[] = [];
  let systemSeen = '';
  const wllama: WllamaLike = {
    loadModel: () => (options.hang ? new Promise(() => {}) : Promise.resolve()),
    formatChat: async (messages) => {
      systemSeen = messages.find((message) => message.role === 'system')?.content ?? '';
      return messages.map((message) => `<${message.role}>${message.content}`).join('') + '<assistant>';
    },
    tokenize: async (text) => Array.from({ length: Math.max(1, Math.ceil(text.length / 50)) }, (_, i) => 100 + i),
    detokenize: async ([token]) => VOCAB[token ?? -1] ?? '',
    decode: async (tokens) => {
      calls.push(`decode:${tokens.length}`);
      return {};
    },
    getLogits: async () => [5, 1, 3, 4].map((token) => ({ token, p: 0.1 })),
    kvRemove: async (keep) => {
      if (!options.rollBack) throw new Error('cannot roll back');
      calls.push(`kvRemove:${keep}`);
    },
    kvClear: async () => void calls.push('kvClear'),
    mustAddBosToken: () => false,
    getBOS: () => 1,
    exit: async () => void calls.push('exit'),
  };
  return { wllama, calls, system: () => systemSeen };
}

function memoryStore(cached: boolean): ModelStore & { downloads: number } {
  const store = {
    downloads: 0,
    size: async () => (cached || store.downloads > 0 ? 10 : 0),
    download: async (_url: string, onProgress: (fraction: number) => void) => {
      store.downloads += 1;
      onProgress(1);
    },
    open: async () => new Blob([new Uint8Array(10)]),
    remove: async () => {},
  };
  return store;
}

const deps = (wllama: WllamaLike, store: ModelStore, online = true): WllamaEngineDeps => ({
  createWllama: async () => wllama,
  store,
  online: () => online,
  now: () => Date.now(),
});

test('loads a cached model single-threaded and decodes a valid command', async () => {
  const fake = fakeWllama({ rollBack: true });
  const config = readCompanionConfig({ VITE_COMPANION_PROMPT: 'task' }, '/w.wasm');
  const engine = createWllamaEngine(config, deps(fake.wllama, memoryStore(true)));
  const states: string[] = [];
  await engine.load((state) => states.push(state.state));
  assert.deepEqual(states, ['loading', 'preparing', 'ready']);
  assert.equal(fake.system(), TASK_DESCRIPTION);
  assert.match(engine.name, /^wllama 2\.3\.7/);
  const out = await engine.generate('Wie weit noch?', new AbortController().signal);
  assert.deepEqual(parseCommand(out.text), { befehl: 'rest', was: 'strecke' });
  assert.ok(
    fake.calls.some((call) => call.startsWith('kvRemove:')),
    'the cached prefix is kept',
  );
});

test('a model that cannot roll back reads the whole prompt per question', async () => {
  const fake = fakeWllama({ rollBack: false });
  const engine = createWllamaEngine(
    readCompanionConfig({ VITE_COMPANION_PROMPT: 'short' }, '/w.wasm'),
    deps(fake.wllama, memoryStore(true)),
  );
  await engine.load();
  assert.equal(fake.system(), 'Befehl als JSON.');
  const state = engine.state();
  assert.match(state.state === 'ready' ? (state.detail ?? '') : '', /Prompt-Tokens je Frage/);
  fake.calls.length = 0;
  await engine.generate('Wie weit noch?', new AbortController().signal);
  assert.equal(fake.calls[0], 'kvClear');
});

test('downloads once when online and refuses without network or a stored model', async () => {
  const store = memoryStore(false);
  const online = createWllamaEngine(
    readCompanionConfig({}, '/w.wasm'),
    deps(fakeWllama({ rollBack: true }).wllama, store),
  );
  const states: string[] = [];
  await online.load((state) => states.push(state.state));
  assert.equal(store.downloads, 1);
  assert.equal(states[0], 'downloading');

  const offline = createWllamaEngine(
    readCompanionConfig({}, '/w.wasm'),
    deps(fakeWllama({ rollBack: true }).wllama, memoryStore(false), false),
  );
  await assert.rejects(offline.load(), /no connection/);
  assert.equal(offline.state().state, 'error');
});

test('a hanging load gives up after the load timeout and leaves the rules in charge', async () => {
  const fake = fakeWllama({ rollBack: true, hang: true });
  const config = { ...readCompanionConfig({}, '/w.wasm'), loadTimeoutMs: 30 };
  const engine = createWllamaEngine(config, deps(fake.wllama, memoryStore(true)));
  await assert.rejects(engine.load(), /has not loaded after 0 s\. On the trail, fixed rules understand the questions/);
  assert.equal(engine.ready(), false);
  assert.ok(fake.calls.includes('exit'));
  await assert.rejects(engine.generate('x', new AbortController().signal), /not loaded/);
});
