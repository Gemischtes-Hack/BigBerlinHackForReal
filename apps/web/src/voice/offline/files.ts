// Offline voice: whisper.cpp tiny.en for speech-to-text, Gradium Phonon for
// text-to-speech, both as WebAssembly in a worker. The runtimes are served
// under /voice/, the weights (not in git) under /models/voice/. The page stores
// all of them in one cache while online (the weights fetched from the asset base,
// VITE_COMPANION_ASSET_BASE); the service worker serves them from it.

export const VOICE_CACHE = 'wander-voice-v1';

export const WHISPER_WORKER = '/voice/whisper/stt-worker.js';
export const WHISPER_MODEL = '/models/voice/whisper/ggml-tiny.en-q8_0.bin';

export const PHONON_MODULE = '/voice/phonon/index.js';
const PHONON_DIR = '/models/voice/phonon/';
export const PHONON_MODEL = {
  weights: { q8: `${PHONON_DIR}model.q8.gguf` },
  tokenizer: `${PHONON_DIR}tokenizer.json`,
  config: `${PHONON_DIR}config.json`,
  voices: { default: `${PHONON_DIR}default-voice.safetensors` },
  defaultVoice: 'default',
};

/** phonon-tts files a single-threaded CPU run loads, relative to its package. */
export const PHONON_RUNTIME = [
  'index.js',
  'hub.js',
  'wav.js',
  'fetch.js',
  'device.js',
  'simd.js',
  'threads.js',
  'worker.js',
  'gpu/codec.js',
  'gpu/dispatch.js',
  'gpu/engine.js',
  'gpu/gguf.js',
  'gpu/kernels.js',
  'gpu/lm.js',
  'gpu/support.js',
  'gpu/weights.js',
  'wasm/phonon_tts.js',
  // Safari has no Relaxed SIMD and takes the plain SIMD build
  'wasm/phonon_tts_simd_bg.wasm',
  'wasm/phonon_tts_bg.wasm',
] as const;

export const VOICE_FILES: readonly string[] = [
  '/voice/whisper/stt-worker.js',
  '/voice/whisper/whisper.js',
  '/voice/whisper/whisper.wasm',
  WHISPER_MODEL,
  ...PHONON_RUNTIME.map((file) => `/voice/phonon/${file}`),
  PHONON_MODEL.weights.q8,
  PHONON_MODEL.tokenizer,
  PHONON_MODEL.config,
  PHONON_MODEL.voices.default,
];

export const isVoicePath = (path: string): boolean => path.startsWith('/voice/') || path.startsWith('/models/voice/');
