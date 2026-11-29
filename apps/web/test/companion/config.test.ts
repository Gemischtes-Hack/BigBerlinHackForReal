import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetUrl, BASE_MODEL, readCompanionConfig, TRAINED_MODEL } from '../../src/companion/index.ts';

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

test('another host for the model files moves the trained model there, not the base model', () => {
  const bucket = 'https://storage.googleapis.com/wander-bbh-2026-models/v1/';
  const config = readCompanionConfig({ VITE_COMPANION_ASSET_BASE: bucket }, '/w.wasm');
  assert.equal(config.assetBase, bucket);
  assert.equal(config.model.url, 'https://storage.googleapis.com/wander-bbh-2026-models/v1/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf');
  assert.equal(config.model.bytes, TRAINED_MODEL.bytes);
  assert.equal(readCompanionConfig({ VITE_COMPANION_ASSET_BASE: bucket, VITE_COMPANION_MODEL_URL: 'base' }, '/w.wasm').model.url, BASE_MODEL.url);
  assert.equal(readCompanionConfig({ VITE_COMPANION_ASSET_BASE: '  ' }, '/w.wasm').model.url, TRAINED_MODEL.url);
  assert.equal(assetUrl('/models/voice/whisper/a.bin', '/cdn/'), '/cdn/voice/whisper/a.bin');
  assert.equal(assetUrl('/voice/whisper/whisper.js', '/cdn'), '/voice/whisper/whisper.js');
});
