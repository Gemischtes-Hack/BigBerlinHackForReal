// Module worker: whisper.cpp (single-threaded WASM) speech-to-text, English.
import createWhisper from './whisper.js';

let M = null, full = null;
self.onmessage = async (e) => {
  const { id, type } = e.data;
  try {
    if (type === 'init') {
      const t0 = performance.now();
      M = await createWhisper({ locateFile: (p) => new URL(p, import.meta.url).href, print: (s) => e.data.debug && console.log('[whisper]', s), printErr: (s) => e.data.debug && console.log('[whisper]', s) });
      const r = await fetch(e.data.modelUrl);
      if (!r.ok) throw new Error(`model HTTP ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      const tFetch = performance.now() - t0;
      const ptr = M._malloc(bytes.length);
      M.HEAPU8.set(bytes, ptr);
      const usedBefore = M._wst_heap_used() / 1048576;
      const ok = M._wst_init(ptr, bytes.length, e.data.flashAttn ? 1 : 0);
      const usedInit = M._wst_heap_used() / 1048576;
      M._free(ptr);
      if (!ok) throw new Error('whisper_init failed');
      full = M.cwrap('wst_full', 'string', ['number', 'number', 'number', 'string', 'number']);
      self.postMessage({ id, ok: true, ms: performance.now() - t0, fetchMs: tFetch, bytes: bytes.length,
        sysinfo: M.UTF8ToString(M._wst_sysinfo()), heapMB: M.HEAPU8.length / 1048576, usedMB: M._wst_heap_used() / 1048576, usedBefore, usedInit, usedModel: M._wst_used_model() / 1048576 });
    } else if (type === 'run') {
      const pcm = e.data.pcm;
      const t0 = performance.now();
      const ptr = M._malloc(pcm.length * 4);
      M.HEAPF32.set(pcm, ptr >> 2);
      const text = full(ptr, pcm.length, e.data.audioCtx | 0, e.data.prompt || '', e.data.maxTokens | 0);
      M._free(ptr);
      self.postMessage({ id, ok: true, text: text.trim(), ms: performance.now() - t0,
        encodeMs: M._wst_timing(0), decodeMs: M._wst_timing(1), heapMB: M.HEAPU8.length / 1048576, usedMB: M._wst_heap_used() / 1048576 });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
