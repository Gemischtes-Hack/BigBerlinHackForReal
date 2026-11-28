// Keeps the GGUF on the device: OPFS where it can be written (WebKit cannot
// keep files above ~250 MB in the Cache API), else the Cache API. Browser only.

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
  const f = await fromOpfs(url);
  if (f) return f.size;
  try {
    const hit = await (await caches.open(CACHE)).match(url);
    return hit ? Number(hit.headers.get('content-length') ?? 1) : 0;
  } catch {
    return 0;
  }
}

async function downloadModel(url: string, onProgress: (f: number) => void, signal?: AbortSignal): Promise<void> {
  if ((await modelSize(url)) > 0) return onProgress(1);
  const res = await fetch(url, signal ? { signal } : {});
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status})`);
  const total = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length') ?? 0);
  let loaded = 0;
  const counted = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) {
        loaded += chunk.byteLength;
        if (total) onProgress(Math.min(0.999, loaded / total));
        c.enqueue(chunk);
      },
    }),
  );
  const dir = await opfsDir();
  const name = fileName(url);
  let handle: FileSystemFileHandle | null = null;
  try {
    handle = dir ? await dir.getFileHandle(name, { create: true }) : null;
  } catch {
    handle = null;
  }
  if (dir && handle && 'createWritable' in handle) {
    try {
      await dir.removeEntry(`${name}.ok`).catch(() => {});
      await counted.pipeTo(await handle.createWritable());
      const size = (await handle.getFile()).size;
      if (total && size !== total) throw new Error(`unvollständig (${size} von ${total} Bytes)`);
      const marker = await (await dir.getFileHandle(`${name}.ok`, { create: true })).createWritable();
      await marker.write(String(size));
      await marker.close();
      return onProgress(1);
    } catch (e) {
      await dir.removeEntry(name).catch(() => {});
      if (signal?.aborted) throw e;
      throw new Error(`Modell konnte nicht gespeichert werden: ${e instanceof Error ? e.message : e}`);
    }
  }
  const cache = await caches.open(CACHE);
  await cache.put(
    url,
    new Response(counted, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(total) } }),
  );
  onProgress(1);
}

async function openModel(url: string): Promise<Blob | null> {
  const f = await fromOpfs(url);
  if (f) return f;
  try {
    const hit = await (await caches.open(CACHE)).match(url);
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

async function deleteModel(url: string): Promise<void> {
  const dir = await opfsDir();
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
