import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_MESSAGE, requestPlan, UNREACHABLE_MESSAGE } from './client.ts';

const plan = () => requestPlan('Tageswanderung von Zermatt zum Schwarzsee', {}, undefined, new AbortController().signal, () => {});

describe('planning requests without a connection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('explains that planning needs a connection when the device is offline', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('navigator', { onLine: false });
    await expect(plan()).rejects.toThrow(OFFLINE_MESSAGE);
  });

  it('names the planning service when the device is online but the request fails', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Load failed'); });
    vi.stubGlobal('navigator', { onLine: true });
    await expect(plan()).rejects.toThrow(UNREACHABLE_MESSAGE);
  });

  it('keeps a cancelled request recognisable as cancelled', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', async () => { controller.abort(); throw new DOMException('Aborted', 'AbortError'); });
    await expect(requestPlan('x', {}, undefined, controller.signal, () => {})).rejects.toThrow('Aborted');
  });
});
