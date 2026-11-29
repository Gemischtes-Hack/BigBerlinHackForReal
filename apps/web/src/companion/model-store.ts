// Keeps the GGUF on the device in 16 MB parts: OPFS where it can be written,
// else the Cache API (WebKit cannot keep one entry above ~250 MB there). A
// dropped connection resumes after the last complete part. Older downloads
// stored as one file stay readable.

export interface ModelStore {
  /** Bytes stored for a finished download, 0 when there is none. */
  size(url: string): Promise<number>;
  download(url: string, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void>;
  open(url: string): Promise<Blob | null>;
  remove(url: string): Promise<void>;
}

const CACHE = 'wander-model-v1';

const fileName = (url: string) => {
  const u = new URL(url, location.href);
  return (u.host + u.pathname).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-180);
};

async function opfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('models', { create: true });
  } catch {
    return null;
  }
}

/** WebKit throws NotReadableError when streaming a large disk-backed blob; read it in 8 MB slices. */
export class SliceBlob extends Blob {
  override stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
    const b = this as Blob;
    const step = 8 << 20;
    let off = 0;
    return new ReadableStream({
      async pull(c) {
        if (off >= b.size) return c.close();
        const buf = await Blob.prototype.slice.call(b, off, Math.min(off + step, b.size)).arrayBuffer();
        off += step;
        c.enqueue(new Uint8Array(buf));
      },
    });
  }
}

async function fromOpfs(url: string): Promise<File | null> {
  const dir = await opfsDir();
  if (!dir) return null;
  try {
    // only a finished download has its marker with the expected size
    const ok = Number(await (await (await dir.getFileHandle(`${fileName(url)}.ok`)).getFile()).text());
    const f = await (await dir.getFileHandle(fileName(url))).getFile();
    return f.size > 0 && f.size === ok ? f : null;
  } catch {
    return null;
  }
}

async function modelSize(url: string): Promise<number> {
  const parts = await fromParts(url);
  if (parts) return parts.size;
  const f = await fromOpfs(url);
  if (f) return f.size;
  try {
    const hit = await (await caches.open(CACHE)).match(url);
    // an entry of the one-file form; anything small is a leftover, not a model
    const length = hit ? Number(hit.headers.get('content-length') ?? 0) : 0;
    return length > 1_000_000 ? length : 0;
  } catch {
    return 0;
  }
}

/** Where the parts of a download go; a part is only kept once it is complete. */
export interface PartSink {
  /** Complete parts stored so far (they cover bytes 0 … done × PART_BYTES). */
  done(): Promise<number>;
  write(index: number, bytes: Uint8Array): Promise<void>;
  /** All parts are there; `total` bytes in `parts` parts. */
  finish(total: number, parts: number): Promise<void>;
  /** Drops every stored part, for a fresh start after a size mismatch. */
  reset(): Promise<void>;
}

export const PART_BYTES = 16 << 20;

export interface ResumeOptions {
  fetch: typeof fetch;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal | undefined;
  /** Attempts after a failure, with a growing pause between them. */
  retries?: number;
  pause?: (ms: number) => Promise<void>;
  partBytes?: number;
  /** A try that receives nothing for this long is cut and retried. */
  stallMs?: number;
}

/** A refusal that will not change on retry (404, 403): reported at once. */
class Refused extends Error {}

/**
 * Downloads in parts so a dropped connection costs at most one part: each try
 * asks for the rest with a Range header (a server that ignores it sends all
 * bytes again; the stored ones are skipped) and stores every complete part.
 */
export async function downloadInParts(url: string, sink: PartSink, options: ResumeOptions): Promise<void> {
  const partBytes = options.partBytes ?? PART_BYTES;
  const pause = options.pause ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const retries = options.retries ?? 5;
  const stallMs = options.stallMs ?? 30_000;
  for (let attempt = 0; ; attempt += 1) {
    let index = await sink.done();
    const offset = index * partBytes;
    const attemptAbort = new AbortController();
    const onOuterAbort = () => attemptAbort.abort();
    options.signal?.addEventListener('abort', onOuterAbort);
    let stall: ReturnType<typeof setTimeout> | undefined;
    const watch = () => {
      clearTimeout(stall);
      stall = setTimeout(() => attemptAbort.abort(), stallMs);
    };
    try {
      watch();
      const res = await options.fetch(url, {
        cache: 'no-store',
        ...(offset > 0 ? { headers: { Range: `bytes=${offset}-` } } : {}),
        signal: attemptAbort.signal,
      });
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)
        throw new Refused(res.status === 404 ? 'Modelldatei nicht gefunden (404)' : `Download abgelehnt (${res.status})`);
      if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status})`);
      const ranged = res.status === 206;
      const length = Number(res.headers.get('content-length') ?? 0);
      const whole = Number(res.headers.get('content-range')?.split('/')[1] ?? 0);
      const total = res.headers.get('content-encoding') ? 0 : ranged ? whole : length;
      let skip = ranged ? 0 : offset;
      let buffer = new Uint8Array(partBytes);
      let filled = 0;
      let stored = offset;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        watch();
        let chunk = value;
        if (skip > 0) {
          const dropped = Math.min(skip, chunk.byteLength);
          skip -= dropped;
          chunk = chunk.subarray(dropped);
        }
        while (chunk.byteLength > 0) {
          const take = Math.min(partBytes - filled, chunk.byteLength);
          buffer.set(chunk.subarray(0, take), filled);
          filled += take;
          chunk = chunk.subarray(take);
          if (filled === partBytes) {
            await sink.write(index, buffer);
            index += 1;
            stored += filled;
            buffer = new Uint8Array(partBytes);
            filled = 0;
          }
        }
        if (total) options.onProgress(Math.min(0.999, (stored + filled) / total));
      }
      if (filled > 0) {
        await sink.write(index, buffer.subarray(0, filled));
        index += 1;
        stored += filled;
      }
      if (total && stored !== total) {
        // parts from another file or an older build: start over instead of resuming forever
        await sink.reset();
        throw new Error(`unvollständig (${stored} von ${total} Bytes)`);
      }
      await sink.finish(stored, index);
      options.onProgress(1);
      return;
    } catch (error) {
      if (options.signal?.aborted || error instanceof Refused) throw error;
      if (attempt >= retries)
        throw attemptAbort.signal.aborted ? new Error('Download hängt, keine Daten seit 30 s') : error;
      await pause(Math.min(30_000, 1_000 * 2 ** attempt));
    } finally {
      clearTimeout(stall);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
}

const partName = (name: string, index: number) => `${name}.part${String(index).padStart(3, '0')}`;
// Cache API keys: a query, not a fragment (the Cache API ignores fragments, so every part would land on one entry)
const partKey = (url: string, index: number) => `${new URL(url, location.href).href}?wander-part=${index}`;
const partsKey = (url: string) => `${new URL(url, location.href).href}?wander-parts`;

/** Parts as files in OPFS, else as entries in the Cache API (WebKit without createWritable). */
async function browserSink(url: string, partBytes = PART_BYTES): Promise<PartSink> {
  const name = fileName(url);
  const dir = await opfsDir();
  let writable = false;
  if (dir) {
    try {
      const probe = await dir.getFileHandle(`${name}.probe`, { create: true });
      writable = 'createWritable' in probe;
      await dir.removeEntry(`${name}.probe`).catch(() => {});
    } catch {
      writable = false;
    }
  }
  const cache = await caches.open(CACHE);
  const key = (index: number) => partKey(url, index);
  return {
    async done() {
      let index = 0;
      for (;;) {
        const size = writable && dir
          ? await dir.getFileHandle(partName(name, index)).then(async (handle) => (await handle.getFile()).size, () => 0)
          : Number((await cache.match(key(index)))?.headers.get('content-length') ?? 0);
        const there = size === partBytes;
        if (!there) return index;
        index += 1;
      }
    },
    async write(index, bytes) {
      if (writable && dir) {
        // the file gets its bytes on close(); done() only counts full-size parts
        const out = await (await dir.getFileHandle(partName(name, index), { create: true })).createWritable();
        // a copy: WebKit writes the whole underlying buffer of a view
        await out.write(bytes.slice() as Uint8Array<ArrayBuffer>);
        await out.close();
      } else {
        await cache.put(key(index), new Response(bytes.slice(), { headers: { 'content-length': String(bytes.byteLength) } }));
      }
    },
    async reset() {
      await deleteModel(url);
    },
    async finish(total, parts) {
      const marker = JSON.stringify({ total, parts, where: writable ? 'opfs' : 'cache' });
      if (writable && dir) {
        const out = await (await dir.getFileHandle(`${name}.parts`, { create: true })).createWritable();
        await out.write(marker);
        await out.close();
      } else {
        await cache.put(partsKey(url), new Response(marker));
      }
    },
  };
}

async function partsMarker(url: string): Promise<{ total: number; parts: number; where: 'opfs' | 'cache' } | null> {
  const dir = await opfsDir();
  try {
    if (dir) return JSON.parse(await (await (await dir.getFileHandle(`${fileName(url)}.parts`)).getFile()).text());
  } catch {
    // not in OPFS
  }
  try {
    const hit = await (await caches.open(CACHE)).match(partsKey(url));
    return hit ? JSON.parse(await hit.text()) : null;
  } catch {
    return null;
  }
}

/** The stored parts as one blob; null when one is missing. */
async function fromParts(url: string): Promise<Blob | null> {
  const marker = await partsMarker(url);
  if (!marker) return null;
  const blobs: Blob[] = [];
  const dir = marker.where === 'opfs' ? await opfsDir() : null;
  const cache = await caches.open(CACHE);
  for (let index = 0; index < marker.parts; index += 1) {
    try {
      if (dir) blobs.push(await (await dir.getFileHandle(partName(fileName(url), index))).getFile());
      else {
        const hit = await cache.match(partKey(url, index));
        if (!hit) return null;
        blobs.push(await hit.blob());
      }
    } catch {
      return null;
    }
  }
  const blob = new Blob(blobs);
  return blob.size === marker.total ? blob : null;
}

async function downloadModel(url: string, onProgress: (f: number) => void, signal?: AbortSignal): Promise<void> {
  if ((await modelSize(url)) > 0) return onProgress(1);
  await downloadInParts(url, await browserSink(url), { fetch: (input, init) => fetch(input, init), onProgress, signal });
}

async function openModel(url: string): Promise<Blob | null> {
  const parts = await fromParts(url);
  if (parts) return parts;
  const f = await fromOpfs(url);
  if (f) return f;
  try {
    const hit = await (await caches.open(CACHE)).match(url);
    const blob = hit ? await hit.blob() : null;
    return blob && blob.size > 1_000_000 ? blob : null;
  } catch {
    return null;
  }
}

async function deleteModel(url: string): Promise<void> {
  const dir = await opfsDir();
  const marker = await partsMarker(url);
  for (let index = 0; index < (marker?.parts ?? 64); index += 1) {
    await dir?.removeEntry(partName(fileName(url), index)).catch(() => {});
    await (await caches.open(CACHE)).delete(partKey(url, index)).catch(() => false);
  }
  await dir?.removeEntry(`${fileName(url)}.parts`).catch(() => {});
  await (await caches.open(CACHE)).delete(partsKey(url)).catch(() => false);
  await dir?.removeEntry(`${fileName(url)}.ok`).catch(() => {});
  await dir?.removeEntry(fileName(url)).catch(() => {});
  await (await caches.open(CACHE)).delete(url).catch(() => false);
}

export const browserModelStore: ModelStore = {
  size: modelSize,
  download: downloadModel,
  open: openModel,
  remove: deleteModel,
};
