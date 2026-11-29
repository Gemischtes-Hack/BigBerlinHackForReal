// Keeps the offline voice files on the device: one pass while online stores
// what is missing in the voice cache, which the service worker serves offline.
import { assetUrl, readAssetBase } from '../../companion/config.ts';
import { VOICE_CACHE, VOICE_FILES } from './files.ts';

/**
 * The weights may come from another host (VITE_COMPANION_ASSET_BASE); they are
 * stored under their /models/… path on our origin, where whisper, Phonon and
 * the service worker look for them.
 */
const ASSET_BASE = readAssetBase(import.meta.env as Record<string, string | undefined>);

export type VoiceStore = { state: 'unknown' } | { state: 'storing'; done: number; total: number } | { state: 'ready' } | { state: 'missing'; missing: number };

async function missingFiles(cache: Cache): Promise<string[]> {
  const missing: string[] = [];
  for (const file of VOICE_FILES) if (!(await cache.match(file))) missing.push(file);
  return missing;
}

export async function voiceStoreState(): Promise<VoiceStore> {
  if (typeof caches === 'undefined') return { state: 'missing', missing: VOICE_FILES.length };
  const missing = await missingFiles(await caches.open(VOICE_CACHE));
  return missing.length === 0 ? { state: 'ready' } : { state: 'missing', missing: missing.length };
}

/** One file at a time keeps peak memory low on iOS; a failed file is tried again next visit. */
export async function storeVoiceFiles(onState: (state: VoiceStore) => void): Promise<VoiceStore> {
  if (typeof caches === 'undefined') return { state: 'missing', missing: VOICE_FILES.length };
  const cache = await caches.open(VOICE_CACHE);
  const missing = await missingFiles(cache);
  let done = VOICE_FILES.length - missing.length;
  let failed = 0;
  for (const file of missing) {
    onState({ state: 'storing', done, total: VOICE_FILES.length });
    try {
      const response = await fetch(assetUrl(file, ASSET_BASE), { cache: 'reload' });
      if (response.ok) await cache.put(file, response);
      else failed += 1;
    } catch {
      failed += 1;
    }
    done += 1;
  }
  const result: VoiceStore = failed === 0 ? { state: 'ready' } : { state: 'missing', missing: failed };
  onState(result);
  return result;
}
