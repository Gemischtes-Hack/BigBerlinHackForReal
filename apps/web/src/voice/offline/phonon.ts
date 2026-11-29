// Offline text-to-speech: Gradium Phonon (English) from phonon-tts, as
// WebAssembly in its own worker, one thread. It streams 24 kHz PCM chunks that
// play through an AudioContext unlocked in the tap.
import { PHONON_MODEL, PHONON_MODULE } from './files.ts';

interface SpeechStream extends AsyncIterable<Float32Array> {
  done: Promise<unknown>;
}

interface Phonon {
  sampleRate: number;
  stream(text: string, options?: { signal?: AbortSignal }): SpeechStream;
  dispose(): void;
}

interface PhononModule {
  PhononTTS: { load(options: Record<string, unknown>): Promise<Phonon> };
}

let tts: Phonon | null = null;
let loading: Promise<Phonon> | null = null;
let context: AudioContext | null = null;
let abort: AbortController | null = null;
const sources = new Set<AudioBufferSourceNode>();

export function loadPhonon(): Promise<Phonon> {
  loading ??= (async () => {
    const { PhononTTS } = (await import(/* @vite-ignore */ PHONON_MODULE)) as PhononModule;
    // the voice cache already keeps the model; the package's own copy would store it twice
    tts = await PhononTTS.load({ lang: 'en', model: PHONON_MODEL, quant: 'q8', cache: false, threads: 1, device: 'cpu' });
    return tts;
  })();
  loading.catch(() => unloadPhonon());
  return loading;
}

export function unloadPhonon(): void {
  stopPhonon();
  try {
    tts?.dispose();
  } catch {
    // already gone
  }
  tts = null;
  loading = null;
}

/** Inside the tap: iOS starts an AudioContext only from a gesture. */
export function unlockContext(): void {
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume();
  const source = context.createBufferSource();
  source.buffer = context.createBuffer(1, 1, context.sampleRate);
  source.connect(context.destination);
  source.start();
}

export function stopPhonon(): void {
  abort?.abort();
  for (const source of sources) {
    try {
      source.stop();
    } catch {
      // not started yet
    }
  }
  sources.clear();
}

/** Speaks `text` and resolves when playback has finished; false when the context would not run. */
export async function speakLocally(text: string): Promise<boolean> {
  const engine = await loadPhonon();
  if (!context) unlockContext();
  const ctx = context!;
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  if (ctx.state !== 'running') return false;
  stopPhonon();
  const controller = (abort = new AbortController());
  let at = 0;
  let last: Promise<void> = Promise.resolve();
  const stream = engine.stream(text, { signal: controller.signal });
  for await (const pcm of stream) {
    const buffer = ctx.createBuffer(1, pcm.length, engine.sampleRate);
    buffer.getChannelData(0).set(pcm);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    // a small lead on the first chunk, so a slow next one does not click
    at = Math.max(at, ctx.currentTime + (at === 0 ? 0.05 : 0));
    source.start(at);
    at += buffer.duration;
    sources.add(source);
    last = new Promise((resolve) => {
      source.onended = () => {
        sources.delete(source);
        resolve();
      };
    });
  }
  await stream.done.catch(() => {});
  await last;
  return true;
}
