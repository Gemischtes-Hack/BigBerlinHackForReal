import {
  commandLines,
  constrainedDecode,
  describeError,
  makeMatcher,
  splitPrompt,
  withTimeout,
  type ChatMessage,
  type CompanionEngine,
  type LoadState,
} from '@wander/offline/companion';
import type { CompanionConfig } from './config.ts';
import { browserModelStore, SliceBlob, type ModelStore } from './model-store.ts';

// wllama 2.3.7 is the last wasm32 build: 2.4 and 3.x need Memory64 and hang on
// a real iPhone in Safari. Single thread, so no cross-origin isolation is
// needed. wllama runs llama.cpp in its own Web Worker. Its grammar sampler does
// not advance, so decoding is constrained in JavaScript.

/** The part of the wllama 2.3.7 API the companion uses. */
export interface WllamaLike {
  loadModel(blobs: Blob[], config: { n_ctx: number; n_batch: number; n_threads: number }): Promise<void>;
  formatChat(messages: ChatMessage[], addAssistant: boolean): Promise<string>;
  tokenize(text: string, special?: boolean): Promise<number[]>;
  detokenize(tokens: number[], returnString: true): Promise<string>;
  decode(tokens: number[], options: { skipLogits?: boolean; abortSignal?: AbortSignal }): Promise<unknown>;
  getLogits(topK?: number): Promise<{ token: number; p: number }[]>;
  kvRemove(nKeep: number, nDiscard: number): Promise<void>;
  kvClear(): Promise<void>;
  mustAddBosToken(): boolean;
  getBOS(): number;
  exit(): Promise<void>;
}

export interface WllamaEngineDeps {
  createWllama(wasmUrl: string): Promise<WllamaLike>;
  store: ModelStore;
  online(): boolean;
  now(): number;
}

const browserDeps: WllamaEngineDeps = {
  async createWllama(wasmUrl) {
    // its bundled typings use extensionless paths, so only the shape above is relied on
    const { Wllama } = (await import('@wllama/wllama/esm/index.js')) as unknown as {
      Wllama: new (paths: Record<string, string>, config: { suppressNativeLog: boolean }) => WllamaLike;
    };
    return new Wllama({ 'single-thread/wllama.wasm': wasmUrl }, { suppressNativeLog: true });
  },
  store: browserModelStore,
  online: () => navigator.onLine,
  now: () => performance.now(),
};

export function createWllamaEngine(config: CompanionConfig, deps: WllamaEngineDeps = browserDeps): CompanionEngine {
  const { model } = config;
  let instance: WllamaLike | null = null;
  let current: LoadState = { state: 'idle' };
  let loading: Promise<void> | null = null;
  const matcher = makeMatcher(commandLines());
  const pieces = new Map<number, string>();
  // The prompt before the sentence stays in the KV cache. Hybrid models such as
  // LFM2 keep a recurrent state that cannot be rolled back; there the whole
  // prompt is read per question.
  let prefix: { tokens: number[]; tail: string; reusable: boolean } | null = null;

  async function canRollBack(w: WllamaLike, tokens: number[]): Promise<boolean> {
    try {
      await w.kvClear();
      await w.decode(tokens.slice(0, 2), { skipLogits: true });
      await w.kvRemove(1, -1);
      return true;
    } catch {
      return false;
    } finally {
      await w.kvClear();
    }
  }

  async function warmPrefix(w: WllamaLike): Promise<NonNullable<typeof prefix>> {
    const split = await splitPrompt(model, (messages) => w.formatChat(messages, true));
    const tokens = await w.tokenize(split.prefix, true);
    if (w.mustAddBosToken() && tokens[0] !== w.getBOS()) tokens.unshift(w.getBOS());
    const reusable = tokens.length >= 2 && (await canRollBack(w, tokens));
    if (reusable) await w.decode(tokens, { skipLogits: true });
    return { tokens, tail: split.tail, reusable };
  }

  /** One question through the model: prefill after the cached prompt, then constrained decoding. */
  async function run(w: WllamaLike, pre: NonNullable<typeof prefix>, sentence: string, signal?: AbortSignal) {
    const t0 = deps.now();
    const tokens = await w.tokenize(sentence + pre.tail, true);
    if (pre.reusable) {
      // drop the previous question, keep the prefix
      await w.kvRemove(pre.tokens.length, -1);
      await w.decode(tokens, signal ? { abortSignal: signal } : {});
    } else {
      await w.kvClear();
      await w.decode([...pre.tokens, ...tokens], signal ? { abortSignal: signal } : {});
    }
    const prefillMs = deps.now() - t0;
    const result = await constrainedDecode(
      {
        top: async (k) => (await w.getLogits(k)).map((entry) => entry.token),
        piece: async (token) => {
          let piece = pieces.get(token);
          if (piece === undefined) {
            piece = await w.detokenize([token], true);
            pieces.set(token, piece);
          }
          return piece;
        },
        accept: async (accepted) => void (await w.decode(accepted, {})),
        tokenize: (text) => w.tokenize(text, false),
      },
      matcher,
      signal ? { signal } : {},
    );
    return {
      text: result.text,
      tokens: result.steps,
      prefillMs,
      decodeMs: deps.now() - t0 - prefillMs,
      worstRank: result.worstRank,
    };
  }

  async function dispose(): Promise<void> {
    const old = instance;
    instance = null;
    loading = null;
    prefix = null;
    current = { state: 'idle' };
    await old?.exit().catch(() => {});
  }

  const isCached = async (): Promise<boolean> => (await deps.store.size(model.url)) > 0;

  return {
    name: `wllama 2.3.7 · ${model.name}`,
    ready: () => current.state === 'ready',
    state: () => current,
    isCached,
    dispose,
    download: (onProgress) => deps.store.download(model.url, onProgress),

    load(onState) {
      if (current.state === 'ready') return Promise.resolve();
      const set = (next: LoadState): void => {
        current = next;
        onState?.(next);
      };
      loading ??= (async () => {
        const t0 = deps.now();
        try {
          if (!(await isCached())) {
            if (!deps.online()) throw new Error('Modell nicht gespeichert und kein Netz');
            set({ state: 'downloading', fraction: 0 });
            await deps.store.download(model.url, (fraction) => set({ state: 'downloading', fraction }));
          }
          set({ state: 'loading' });
          const blob = await deps.store.open(model.url);
          if (blob === null) throw new Error('Modelldatei nicht lesbar');
          const w = await deps.createWllama(config.wasmUrl);
          instance = w;
          pieces.clear();
          await withTimeout(
            w.loadModel([new SliceBlob([blob])], { n_ctx: config.contextTokens, n_batch: 256, n_threads: 1 }),
            config.loadTimeoutMs,
          );
          const loadMs = Math.round(deps.now() - t0);
          set({ state: 'preparing' });
          const w0 = deps.now();
          prefix = await withTimeout(warmPrefix(w), config.loadTimeoutMs);
          // one question before the first real one: the first decode after loading is
          // much slower (wasm warm-up, token pieces), the hiker should not wait for it
          await withTimeout(run(w, prefix, 'Wie weit ist es noch?'), config.loadTimeoutMs).catch(() => undefined);
          const cache = prefix.reusable
            ? `Prompt-Anfang (${prefix.tokens.length} Tokens) im Cache`
            : `${prefix.tokens.length} Prompt-Tokens je Frage`;
          set({
            state: 'ready',
            loadMs,
            warmMs: Math.round(deps.now() - w0),
            detail: `${Math.round(blob.size / 1e6)} MB, 1 Thread, ${cache}`,
          });
        } catch (error) {
          const message = describeError(error);
          await dispose();
          set({ state: 'error', message });
          throw new Error(message);
        }
      })();
      return loading;
    },

    async generate(sentence, signal) {
      const w = instance;
      const pre = prefix;
      if (w === null || pre === null || current.state !== 'ready') throw new Error('Modell nicht geladen');
      return run(w, pre, sentence, signal);
    },
  };
}
