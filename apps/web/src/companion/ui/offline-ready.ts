// The companion's offline parts for the whole visit: one model engine that
// survives navigation, and the step that makes the companion ready without
// network (model + offline voice), started from the Unterwegs notice or from
// "Offline speichern" of any tour.
import type { CompanionEngine, LoadState } from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { storeVoiceFiles, voiceStoreState } from '../../voice/offline/offline.ts';
import { readCompanionConfig } from '../config.ts';
import { createWllamaEngine } from '../wllama-engine.ts';

export const companionConfig = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

/**
 * One model for the whole visit: leaving Unterwegs and coming back keeps it
 * loaded instead of reading 229 MB again. Screens subscribe to its state.
 */
export const shared = {
  engine: null as CompanionEngine | null,
  state: { state: 'idle' } as LoadState,
  cached: null as boolean | null,
  listeners: new Set<() => void>(),
  set(next: Partial<{ state: LoadState; cached: boolean | null }>) {
    if (next.state) shared.state = next.state;
    if (next.cached !== undefined) shared.cached = next.cached;
    for (const listener of shared.listeners) listener();
  },
  get(): CompanionEngine {
    shared.engine ??= createWllamaEngine(companionConfig);
    return shared.engine;
  },
  /** Resolves when the model is ready, rejects with the reason it is not. */
  loaded(): Promise<void> {
    return shared
      .get()
      .load((state) => shared.set({ state, ...(state.state === 'ready' ? { cached: true } : {}) }));
  },
  load() {
    void shared.loaded().catch(() => {});
  },
};

const READY_KEY = 'wander.companionReadyAt';

/** When this device last finished making the companion ready without network (Diagnose). */
export function readyAt(): string | null {
  try {
    return window.localStorage.getItem(READY_KEY);
  } catch {
    return null;
  }
}

/** Model and offline voice on this device, so the companion answers and speaks without network. */
export async function prepareCompanionOffline(): Promise<void> {
  await shared.loaded();
  if ((await voiceStoreState()).state !== 'ready') {
    const voice = await storeVoiceFiles(() => {});
    if (voice.state !== 'ready') throw new Error('Sprachdateien für ohne Netz nicht vollständig gespeichert.');
  }
  try {
    window.localStorage.setItem(READY_KEY, new Date().toISOString());
  } catch {
    /* storage can be blocked; Diagnose then shows no date */
  }
}
