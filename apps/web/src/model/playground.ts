// The benchmark page's two models: the untrained LFM2.5-350M base and the
// trained r11 student, both through the same wllama 2.3.7 engine, the same
// short prompt ("Befehl als JSON.") and the same constrained decoder (schema v1).
// On phones only one model stays in memory: the other is read again from
// device storage when it is its turn, so the tab never holds two.
import { parseCommand, serializeCommand, type Command, type CompanionEngine, type LoadState } from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { assetUrl, BASE_MODEL, readCompanionConfig } from '../companion/config.ts';
import { createWllamaEngine } from '../companion/wllama-engine.ts';

export const config = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

export type Which = 'trained' | 'base';

/** The base GGUF in our bucket (same file as LiquidAI/LFM2.5-350M-GGUF, Q4_K_M), with the trained model's prompt. */
export const BASE_FILE = '/models/LFM2.5-350M-Q4_K_M.gguf';
const profiles = {
  trained: config.model,
  base: { ...BASE_MODEL, name: 'LFM2.5-350M base', url: assetUrl(BASE_FILE, config.assetBase), prompt: config.model.prompt },
};
export const MODEL_BYTES = { trained: profiles.trained.bytes, base: profiles.base.bytes };

/** iPhone, iPad or a device reporting ≤ 4 GB: one model in memory at a time. */
export const onePerTab = ((): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return ios || (memory !== undefined && memory <= 4);
})();

export interface ModelView {
  load: LoadState;
  /** The file is on this device. */
  stored: boolean | null;
  /** The user asked for this model (the trained one always). */
  wanted: boolean;
}

/**
 * The wasm runtime, fetched once while online and kept as a blob URL: on a phone a
 * model is created again after a switch, possibly in airplane mode, and this page
 * has no service worker to serve the file.
 */
let wasm: Promise<string> | null = null;
function wasmUrlForTab(): Promise<string> {
  wasm ??= fetch(config.wasmUrl)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'application/wasm' }));
    })
    .catch((error: unknown) => {
      wasm = null;
      throw error;
    });
  return wasm;
}

const engines: Partial<Record<Which, CompanionEngine>> = {};
async function engineFor(which: Which): Promise<CompanionEngine> {
  const wasmUrl = await wasmUrlForTab();
  return (engines[which] ??= createWllamaEngine({ ...config, wasmUrl, model: profiles[which] }));
}

const views: Record<Which, ModelView> = {
  trained: { load: { state: 'idle' }, stored: null, wanted: true },
  base: { load: { state: 'idle' }, stored: null, wanted: false },
};
const listeners = new Set<() => void>();
let snapshot = { ...views };
function set(which: Which, next: Partial<ModelView>): void {
  views[which] = { ...views[which], ...next };
  snapshot = { ...views };
  for (const listener of listeners) listener();
}
export const models = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => snapshot,
};

/** Checks which files are stored; the trained model then loads by itself. */
export async function checkStored(): Promise<void> {
  const [trainedEngine, baseEngine] = await Promise.all([engineFor('trained'), engineFor('base')]);
  const [trained, base] = await Promise.all([trainedEngine.isCached(), baseEngine.isCached()]);
  set('trained', { stored: trained });
  set('base', { stored: base, wanted: base });
  if (trained) void ensure('trained').catch(() => undefined);
}

/** One model in memory, ready to answer; on phones the other one leaves memory first. */
async function ensure(which: Which): Promise<void> {
  const other: Which = which === 'trained' ? 'base' : 'trained';
  if (onePerTab && engines[other]?.state().state !== 'idle' && engines[other]) {
    await engines[other]!.dispose();
    set(other, { load: { state: 'idle' } });
  }
  await (await engineFor(which)).load((load) => set(which, { load, ...(load.state === 'ready' ? { stored: true } : {}) }));
}

/** Downloads (and on a laptop loads) a model the user asked for. */
export async function want(which: Which): Promise<void> {
  set(which, { wanted: true });
  try {
    if (onePerTab && which === 'base' && views.trained.load.state === 'ready') {
      // keep the trained model in memory; the base file only goes to storage for now
      const base = await engineFor('base');
      if (!(await base.isCached())) {
        set('base', { load: { state: 'downloading', fraction: 0 } });
        await base.download((fraction) => set('base', { load: { state: 'downloading', fraction } }));
      }
      set('base', { stored: true, load: { state: 'idle' } });
      return;
    }
    await ensure(which);
  } catch (error) {
    set(which, { load: { state: 'error', message: error instanceof Error ? error.message : String(error) } });
  }
}

/** Models to run, the one in memory first so a phone switches as rarely as possible. */
export function order(): Which[] {
  const wanted = (['trained', 'base'] as const).filter((which) => views[which].wanted && views[which].stored !== false);
  return wanted.sort((a, b) => Number(engines[b]?.ready() ?? false) - Number(engines[a]?.ready() ?? false));
}

export interface Output {
  text: string;
  command: Command | null;
  ms: number;
}

/** One sentence through one model, raw: no emergency rules, no keyword fallback. */
export async function run(which: Which, sentence: string): Promise<Output> {
  await ensure(which);
  const t0 = performance.now();
  const out = await (await engineFor(which)).generate(sentence, new AbortController().signal);
  return { text: out.text, command: parseCommand(out.text), ms: performance.now() - t0 };
}

/** Same command as the expected JSON line (both read and written by the schema). */
export function matches(output: Output | null | undefined, expected: string): boolean {
  const gold = parseCommand(expected);
  return Boolean(output?.command && gold && serializeCommand(output.command) === serializeCommand(gold));
}

export const commandText = (output: Output): string => (output.command ? serializeCommand(output.command) : output.text || '(nothing)');

export type { LoadState };
