import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiStatusText, SESSION_EXPIRED, watchSession } from './session.ts';

describe('ended sign-in', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names a 401 as an ended sign-in and keeps other statuses', () => {
    expect(apiStatusText(401)).toBe('Anmeldung abgelaufen');
    expect(apiStatusText(502)).toBe('API 502');
  });

  it('reports a 401 from the API once, but not from sign-in pages or other hosts', async () => {
    const target = new EventTarget();
    const seen: string[] = [];
    target.addEventListener(SESSION_EXPIRED, () => seen.push('expired'));
    const fakeWindow = Object.assign(target, { fetch: async () => new Response('{}', { status: 401 }) });
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('location', new URL('https://wander.example/#plan'));
    watchSession();
    const answer = await window.fetch('/api/planning/annotate', { method: 'POST' });
    expect(answer.status).toBe(401);
    await window.fetch('/api/auth/session');
    await window.fetch('https://tiles.example/1/2/3.png');
    expect(seen).toEqual(['expired']);
  });
});
