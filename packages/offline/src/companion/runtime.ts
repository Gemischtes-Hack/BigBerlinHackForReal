// The on-device model sits behind these interfaces so the runtime can be swapped
// and faked in tests. Browser adapters live in the clients.

export interface Generation {
  text: string;
  tokens?: number;
  /** Reading the sentence until the first token can be picked. */
  prefillMs?: number;
  decodeMs?: number;
  /** Constrained decoding: rank of the least likely token picked (0 = always the model's first choice). */
  worstRank?: number;
}

/** Anything that turns a sentence into model text. */
export interface Engine {
  ready(): boolean;
  generate(sentence: string, signal: AbortSignal): Promise<Generation>;
}

export type LoadState =
  | { state: 'idle' }
  | { state: 'downloading'; fraction: number }
  | { state: 'loading' }
  | { state: 'preparing' }
  | { state: 'ready'; loadMs: number; warmMs?: number; detail?: string }
  | { state: 'error'; message: string };

export interface CompanionEngine extends Engine {
  readonly name: string;
  state(): LoadState;
  isCached(): Promise<boolean>;
  /** Downloads and keeps the model without loading it. */
  download(onProgress: (fraction: number) => void): Promise<void>;
  load(onState?: (state: LoadState) => void): Promise<void>;
  dispose(): Promise<void>;
}

/** A runtime that has not finished loading by then is given up; the rules answer meanwhile. */
export const LOAD_TIMEOUT_MS = 60_000;
/** Per sentence. The short model needs 2–3 s on an iPhone, long sentences about 6 s. */
export const ANSWER_TIMEOUT_MS = 8_000;

export class LoadTimeoutError extends Error {
  constructor(ms: number) {
    super(
      `The language model has not loaded after ${Math.round(ms / 1000)} s. On the trail, fixed rules understand the questions.`,
    );
    this.name = 'LoadTimeoutError';
  }
}

/** Rejects after `ms`; a hanging runtime must not block the companion. */
export function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        onTimeout?.();
        reject(new LoadTimeoutError(ms));
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** English message for anything a runtime throws. */
export function describeError(error: unknown): string {
  if (error instanceof LoadTimeoutError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  if (/memory|out of bounds|oom|allocation/i.test(message))
    return `Not enough memory for the language model (${message}).`;
  if (/fetch|network|download/i.test(message)) return `Language model could not be loaded (${message}).`;
  return `Language model error: ${message}`;
}
