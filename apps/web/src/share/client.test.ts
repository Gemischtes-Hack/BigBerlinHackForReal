import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleTour } from '@wander/contracts/fixtures';
import { loadShare, rememberedLink, shareTour } from './client.ts';

class MemoryStorage {
  private items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
}

describe('share client', () => {
  beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the link on this device only, for the share it belongs to', async () => {
    const view = { plan: {}, createdAt: 'a', expiresAt: '2026-10-11T12:40:16.000Z', checkedInAt: null, messages: [], smsMode: 'dry-run', link: 'https://w.test/api/share/x' };
    const fetch = vi.fn(async () => Response.json(view));
    vi.stubGlobal('fetch', fetch);
    await shareTour(exampleTour, { alarmAfterMin: 120, notify: false });
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toMatchObject({ alarmAfterMin: 120, notify: false, tour: { id: exampleTour.id } });
    expect(rememberedLink(exampleTour.id, view.expiresAt)).toBe(view.link);
    expect(rememberedLink(exampleTour.id, 'another share')).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...view, link: undefined })));
    expect((await loadShare(exampleTour.id))?.link).toBe(view.link);
  });

  it('sends DELETE without a JSON content type', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const { endShare, removeContact } = await import('./client.ts');
    await endShare(exampleTour.id);
    await removeContact();
    for (const call of fetch.mock.calls as unknown as [string, RequestInit][]) expect(call[1].headers).toBeUndefined();
  });

  it('reads a missing share as none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    expect(await loadShare(exampleTour.id)).toBeNull();
  });
});
