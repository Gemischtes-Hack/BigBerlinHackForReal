import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelAlert, defaultTime, dueInstant, isTomorrow, loadAlert, setAlert } from './client.ts';

describe('late-return alert client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('turns a local time into the next such instant', () => {
    const now = new Date(2026, 10, 29, 10, 30).getTime();
    expect(dueInstant('16:00', now)).toBe(new Date(2026, 10, 29, 16, 0).toISOString());
    expect(dueInstant('09:00', now)).toBe(new Date(2026, 10, 30, 9, 0).toISOString());
    expect(dueInstant('10:30', now)).toBe(new Date(2026, 10, 30, 10, 30).toISOString());
    expect(dueInstant('25:00', now)).toBeNull();
    expect(isTomorrow(dueInstant('09:00', now)!, now)).toBe(true);
    expect(isTomorrow(dueInstant('16:00', now)!, now)).toBe(false);
  });

  it('proposes six hours ahead on a quarter hour', () => {
    expect(defaultTime(new Date(2026, 10, 29, 10, 31).getTime())).toBe('16:45');
    expect(defaultTime(new Date(2026, 10, 29, 20, 0).getTime())).toBe('02:00');
  });

  it('posts the alert and the cancel, and reads no alert as undefined', async () => {
    const view = { alert: { id: 'a', status: 'scheduled' }, smsMode: 'dry-run' };
    const fetch = vi.fn(async () => Response.json(view));
    vi.stubGlobal('fetch', fetch);
    await setAlert('t1', { dueAt: '2026-11-29T16:00:00.000Z', phone: '+41790000000' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/tours/t1/alert');
    expect(JSON.parse(String(init.body))).toEqual({ dueAt: '2026-11-29T16:00:00.000Z', phone: '+41790000000' });
    await cancelAlert('t1');
    expect((fetch.mock.calls[1] as unknown as [string])[0]).toBe('/api/tours/t1/alert/cancel');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    expect(await loadAlert('t1')).toBeUndefined();
  });
});
