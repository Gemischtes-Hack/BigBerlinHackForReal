import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadInParts, type PartSink } from '../../src/companion/model-store.ts';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

function memorySink() {
  const parts: Uint8Array[] = [];
  let finished: { total: number; parts: number } | null = null;
  const sink: PartSink = {
    done: async () => parts.length,
    write: async (index, part) => void (parts[index] = part.slice()),
    finish: async (total, count) => void (finished = { total, parts: count }),
    reset: async () => void parts.splice(0),
  };
  return { sink, parts, finished: () => finished, joined: () => Uint8Array.from(parts.flatMap((p) => [...p])) };
}

/** A server that honours Range (or not) and can drop the connection after `cutAfter` bytes once. */
function server(file: Uint8Array, { ranges = true, cutAfter = Infinity } = {}) {
  const asked: (string | null)[] = [];
  let cut = cutAfter;
  const fetch = (async (_url: string, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range ?? null;
    asked.push(range);
    const from = ranges && range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const body = file.subarray(from);
    const limit = cut;
    cut = Infinity;
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= body.length) return controller.close();
        const chunk = body.subarray(sent, sent + 7);
        if (sent + chunk.length > limit) return controller.error(new Error('connection lost'));
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    });
    const headers: Record<string, string> = { 'content-length': String(body.length) };
    if (ranges && range) headers['content-range'] = `bytes ${from}-${file.length - 1}/${file.length}`;
    return new Response(stream, { status: ranges && range ? 206 : 200, headers });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const quick = { pause: async () => {}, partBytes: 32 };

test('a model downloads in parts and reports progress up to 1', async () => {
  const file = bytes(100);
  const store = memorySink();
  const seen: number[] = [];
  await downloadInParts('/m.gguf', store.sink, { ...quick, fetch: server(file).fetch, onProgress: (f) => seen.push(f) });
  assert.deepEqual(store.joined(), file);
  assert.deepEqual(store.finished(), { total: 100, parts: 4 });
  assert.equal(seen.at(-1), 1);
});

test('a dropped connection resumes after the last complete part with a Range request', async () => {
  const file = bytes(100);
  const store = memorySink();
  const remote = server(file, { cutAfter: 70 });
  await downloadInParts('/m.gguf', store.sink, { ...quick, fetch: remote.fetch, onProgress: () => {} });
  assert.deepEqual(store.joined(), file);
  assert.deepEqual(remote.asked, [null, 'bytes=64-']);
});

test('a server without Range support sends everything again; the stored parts are skipped', async () => {
  const file = bytes(100);
  const store = memorySink();
  const remote = server(file, { ranges: false, cutAfter: 40 });
  await downloadInParts('/m.gguf', store.sink, { ...quick, fetch: remote.fetch, onProgress: () => {} });
  assert.deepEqual(store.joined(), file);
});

test('after the last retry the error reaches the caller', async () => {
  const failing = (async () => new Response(null, { status: 503 })) as typeof globalThis.fetch;
  await assert.rejects(
    downloadInParts('/m.gguf', memorySink().sink, { ...quick, retries: 2, fetch: failing, onProgress: () => {} }),
    /503/,
  );
});

test('stored parts that do not fit the file are dropped and the download starts over', async () => {
  const file = bytes(100);
  const store = memorySink();
  store.parts.push(bytes(32), bytes(32), bytes(32), bytes(32)); // 128 bytes from an older file
  const remote = server(file);
  await downloadInParts('/m.gguf', store.sink, { ...quick, fetch: remote.fetch, onProgress: () => {} });
  assert.deepEqual(store.joined(), file);
  assert.deepEqual(remote.asked, ['bytes=128-', null]);
});

test('a missing file is reported at once, not retried', async () => {
  let calls = 0;
  const missing = (async () => {
    calls += 1;
    return new Response(null, { status: 404 });
  }) as typeof globalThis.fetch;
  await assert.rejects(downloadInParts('/m.gguf', memorySink().sink, { ...quick, fetch: missing, onProgress: () => {} }), /nicht gefunden \(404\)/);
  assert.equal(calls, 1);
});

test('a download that stops sending is cut and retried, then reported', async () => {
  const hanging = (async (_url: string, init?: RequestInit) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(4));
          init?.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
        },
      }),
      { headers: { 'content-length': '100' } },
    )) as typeof globalThis.fetch;
  await assert.rejects(
    downloadInParts('/m.gguf', memorySink().sink, { ...quick, retries: 1, stallMs: 20, fetch: hanging, onProgress: () => {} }),
    /hängt/,
  );
});
