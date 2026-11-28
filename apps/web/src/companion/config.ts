import type { ModelProfile, PromptMode } from '@wander/offline/companion';
import { ANSWER_TIMEOUT_MS, LOAD_TIMEOUT_MS } from '@wander/offline/companion';

// Model settings for the browser companion. Values come from VITE_COMPANION_*
// build variables; none of them is a secret.

/** Base LFM2.5-350M without training: answers need the hint after the sentence. */
export const BASE_MODEL: ModelProfile = {
  id: 'lfm2.5-350m-q4_k_m',
  name: 'LFM2.5-350M (Grundmodell)',
  url: 'https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/main/LFM2.5-350M-Q4_K_M.gguf',
  bytes: 229_312_224,
  prompt: 'hint',
};

/**
 * The trained student (run r11, short prompt), served from our origin. The GGUF
 * is not in git: the host serves it under /models/ (vite: WANDER_MODELS_DIR).
 */
export const TRAINED_MODEL: ModelProfile = {
  id: 'wander-lfm2.5-350m-r11-short-q4_k_m',
  name: 'Wander LFM2.5-350M (trainiert)',
  url: '/models/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf',
  bytes: 229_314_720,
  prompt: 'short',
};

export interface CompanionConfig {
  model: ModelProfile;
  /** single-thread/wllama.wasm from @wllama/wllama 2.3.7, served from our origin. */
  wasmUrl: string;
  /** Per sentence. */
  timeoutMs: number;
  loadTimeoutMs: number;
  contextTokens: number;
}

const PROMPTS: readonly PromptMode[] = ['task', 'short', 'hint', 'none'];

const positive = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Reads the build variables. Without any, the trained model runs. Another model
 * is selected with VITE_COMPANION_MODEL_URL, _MODEL_BYTES, _MODEL_NAME and
 * _PROMPT (the prompt it was trained with, usually "short");
 * VITE_COMPANION_MODEL_URL=base picks the untrained base model.
 */
export function readCompanionConfig(env: Record<string, string | undefined>, wasmUrl: string): CompanionConfig {
  const prompt = env.VITE_COMPANION_PROMPT;
  const url = env.VITE_COMPANION_MODEL_URL;
  const promptMode = PROMPTS.includes(prompt as PromptMode) ? { prompt: prompt as PromptMode } : {};
  let model: ModelProfile = { ...TRAINED_MODEL, ...promptMode };
  if (url === 'base') model = { ...BASE_MODEL, ...promptMode };
  else if (url)
    model = {
      id: env.VITE_COMPANION_MODEL_ID || url.split('/').pop() || 'companion',
      name: env.VITE_COMPANION_MODEL_NAME || 'Begleitmodell',
      url,
      bytes: positive(env.VITE_COMPANION_MODEL_BYTES, 0),
      prompt: 'short',
      ...promptMode,
    };
  return {
    model,
    wasmUrl: env.VITE_WLLAMA_WASM_URL || wasmUrl,
    timeoutMs: positive(env.VITE_COMPANION_TIMEOUT_MS, ANSWER_TIMEOUT_MS),
    loadTimeoutMs: positive(env.VITE_COMPANION_LOAD_TIMEOUT_MS, LOAD_TIMEOUT_MS),
    contextTokens: positive(env.VITE_COMPANION_CONTEXT_TOKENS, 1024),
  };
}
