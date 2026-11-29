import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiStatusText, SESSION_EXPIRED, watchSession } from './session.ts';

describe('ended sign-in', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names a 401 as an ended sign-in and keeps other statuses', () => {
    expect(apiStatusText(401)).toBe('Session expired');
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

type Call = { url: string; body?: unknown };

function fakeWindow(answers: (url: string, n: number) => Response) {
  const calls: Call[] = [];
  const events: string[] = [];
  const target = new EventTarget();
  target.addEventListener(SESSION_EXPIRED, () => events.push('expired'));
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body });
    return answers(url, calls.filter((c) => c.url === url).length);
  }) as typeof fetch;
  Object.assign(target, { fetch: fetchImpl });
  Object.assign(globalThis, { window: target, location: new URL('https://wander.test/') });
  return { calls, events, target: target as unknown as Window };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'location');
});

describe('watchSession', () => {
  it('guest mode: a 401 before the guest existed gets a guest and is sent once more', async () => {
    const { calls, events, target } = fakeWindow((url, n) => {
      if (url === '/api/auth/session') return new Response(JSON.stringify({ authenticated: true, user: { id: 'g1', guest: true } }), { status: 200 });
      return new Response('{}', { status: n === 1 ? 401 : 200 });
    });
    watchSession();
    const response = await target.fetch('/api/planning/plan', { method: 'POST', body: '{"sentence":"x"}' });
    expect(response.status).toBe(200);
    expect(calls.map((c) => c.url)).toEqual(['/api/planning/plan', '/api/auth/session', '/api/planning/plan']);
    expect(events).toEqual([]);
  });

  it('without guests a 401 still ends in the sign-in prompt', async () => {
    const { events, target } = fakeWindow(() => new Response('{}', { status: 401 }));
    watchSession();
    const response = await target.fetch('/api/tours');
    expect(response.status).toBe(401);
    expect(events).toEqual(['expired']);
  });
});
