import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadMapFiles, TILE_RETRY_MS, type DownloadMap } from './map-download.ts';

const map: DownloadMap = {
  tiles: [{ z: 12, x: 2135, y: 1456 }, { z: 12, x: 2136, y: 1456 }] as DownloadMap['tiles'],
  bounds: [7.7, 45.9, 7.8, 46.1],
  minzoom: 12,
  maxzoom: 12,
  maxBytes: 1_000_000,
  permission: { providerId: 'test', providerName: 'Test', attribution: 'Test', license: 'test', offline: 'allowed' } as unknown as DownloadMap['permission'],
};
const png = () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } });

describe('map tile download', () => {
  afterEach(() => vi.unstubAllGlobals());
  TILE_RETRY_MS.fill(1);

  it('retries a tile that the upstream answers with a busy or server error', async () => {
    const answers = [new Response('busy', { status: 503 }), new Response('later', { status: 429 })];
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return url.endsWith('/2135/1456') ? answers.shift() ?? png() : png();
    });
    const files = await downloadMapFiles(map, new AbortController().signal);
    expect(files.filter((file) => file.path.startsWith('tiles/'))).toHaveLength(2);
    expect(calls.filter((url) => url.endsWith('/2135/1456'))).toHaveLength(3);
  });

  it('retries a dropped connection and gives up with the usual message after the last try', async () => {
    let tries = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/2135/1456')) {
        tries += 1;
        throw new TypeError('Failed to fetch');
      }
      return png();
    });
    await expect(downloadMapFiles(map, new AbortController().signal)).rejects.toThrow('Eine benötigte Kartenkachel war nicht verfügbar');
    expect(tries).toBe(TILE_RETRY_MS.length + 1);
  });

  it('does not retry a tile the proxy refuses', async () => {
    let tries = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/2135/1456')) {
        tries += 1;
        return new Response('not found', { status: 404 });
      }
      return png();
    });
    await expect(downloadMapFiles(map, new AbortController().signal)).rejects.toThrow('Eine benötigte Kartenkachel');
    expect(tries).toBe(1);
  });
});
