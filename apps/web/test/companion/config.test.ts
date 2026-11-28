import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE_MODEL, readCompanionConfig, TRAINED_MODEL } from '../../src/companion/index.ts';

test('without build variables the trained model runs with the short prompt and the 60 s load limit', () => {
  const config = readCompanionConfig({}, '/assets/wllama.wasm');
  assert.deepEqual(config.model, TRAINED_MODEL);
  assert.equal(config.model.prompt, 'short');
  assert.equal(config.model.url, '/models/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf');
  assert.equal(config.loadTimeoutMs, 60_000);
  assert.equal(config.timeoutMs, 8_000);
  assert.equal(config.wasmUrl, '/assets/wllama.wasm');
});

test('the base model is still available and takes the hint', () => {
  const config = readCompanionConfig({ VITE_COMPANION_MODEL_URL: 'base' }, '/w.wasm');
  assert.deepEqual(config.model, BASE_MODEL);
  assert.equal(config.model.prompt, 'hint');
});

test('a trained model brings the prompt it was trained with, short by default', () => {
  const env = {
    VITE_COMPANION_MODEL_URL: '/models/lfm2.5-350m-wander-ab12.gguf',
    VITE_COMPANION_MODEL_BYTES: '229000000',
    VITE_COMPANION_MODEL_NAME: 'LFM2.5-350M, trainiert',
  };
  const config = readCompanionConfig(env, '/w.wasm');
  assert.equal(config.model.prompt, 'short');
  assert.equal(config.model.id, 'lfm2.5-350m-wander-ab12.gguf');
  assert.equal(config.model.bytes, 229_000_000);
  assert.equal(readCompanionConfig({ ...env, VITE_COMPANION_PROMPT: 'task' }, '/w.wasm').model.prompt, 'task');
  assert.equal(readCompanionConfig({ ...env, VITE_COMPANION_PROMPT: 'bogus' }, '/w.wasm').model.prompt, 'short');
  assert.equal(readCompanionConfig({ VITE_COMPANION_LOAD_TIMEOUT_MS: '-1' }, '/w.wasm').loadTimeoutMs, 60_000);
});
