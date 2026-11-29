// Offline speech-to-text: whisper.cpp tiny.en (q8_0, 44 MB) as single-threaded
// WebAssembly in a worker. English only. The worker lives from the tap until the
// transcript is ready, so it never shares memory with Phonon.
import { WHISPER_MODEL, WHISPER_WORKER } from './files.ts';

export const WHISPER_RATE = 16_000;

interface Reply {
  id: number;
  ok: boolean;
  error?: string;
  text?: string;
}

let worker: Worker | null = null;
let loading: Promise<void> | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>();

function call(message: Record<string, unknown>, transfer: Transferable[] = []): Promise<Reply> {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ ...message, id }, transfer);
  });
}

/** Starts the worker and reads the model (from the voice cache once stored). */
export function loadWhisper(): Promise<void> {
  loading ??= (async () => {
    worker = new Worker(WHISPER_WORKER, { type: 'module' });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const waiting = pending.get(event.data.id);
      if (!waiting) return;
      pending.delete(event.data.id);
      if (event.data.ok) waiting.resolve(event.data);
      else waiting.reject(new Error(event.data.error ?? 'whisper failed'));
    };
    await call({ type: 'init', modelUrl: new URL(WHISPER_MODEL, location.href).href });
  })();
  loading.catch(() => unloadWhisper());
  return loading;
}

/** Frees the worker and its ~250 MB heap. */
export function unloadWhisper(): void {
  worker?.terminate();
  worker = null;
  loading = null;
  for (const waiting of pending.values()) waiting.reject(new Error('unloaded'));
  pending.clear();
}

/** Mono 16-bit PCM at 16 kHz in, the cleaned transcript out. */
export async function transcribeLocally(pcm16: Uint8Array): Promise<string> {
  await loadWhisper();
  const view = new Int16Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength >> 1);
  // whisper needs at least a second; short clips are padded with silence
  const pcm = new Float32Array(Math.max(view.length, WHISPER_RATE * 1.1));
  for (let i = 0; i < view.length; i += 1) pcm[i] = view[i]! / 32768;
  const seconds = pcm.length / WHISPER_RATE;
  // The encoder window follows the clip (50 frames per second, at least 256):
  // a short question needs far less than the full 30 s and runs much faster.
  const audioCtx = Math.min(1500, Math.max(256, Math.ceil(((seconds + 1.5) * 50) / 64) * 64));
  const maxTokens = Math.round(12 + seconds * 5);
  const reply = await call({ type: 'run', pcm, audioCtx, maxTokens, prompt: '' }, [pcm.buffer]);
  return dedupe(cleanup(reply.text ?? ''));
}

function cleanup(text: string): string {
  return text
    .replace(/\[(BLANK_AUDIO|MUSIC|NOISE)[^\]]*\]|\([^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A small window makes whisper repeat itself: "When is dark? When is dark?" keeps one. */
export function dedupe(text: string): string {
  const parts = (text.match(/[^.?!]+[.?!]?/g) ?? []).map((part) => part.trim()).filter(Boolean);
  const norm = (part: string) => part.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const out: string[] = [];
  for (const part of parts) {
    if (out.some((kept) => norm(kept) === norm(part))) continue;
    // a cut-off repeat at the end ("… tour? How far")
    if (!/[.?!]$/.test(part) && out.some((kept) => norm(kept).startsWith(norm(part)))) continue;
    out.push(part);
  }
  return out.join(' ');
}
