import { describe, expect, it } from 'vitest';
import { requireAccount } from './account.ts';
import { GUEST_LIMIT } from './handoff/guest-session.ts';

const answer = (status: number) => (async () => new Response('{}', { status })) as typeof fetch;

describe('requireAccount', () => {
  it('sends a visitor without a session to the sign-in page', async () => {
    const went: string[] = [];
    await requireAccount(answer(401), (url) => went.push(url));
    expect(went).toEqual(['/api/auth/login']);
  });

  it('stays on the page with a session', async () => {
    const went: string[] = [];
    await requireAccount(answer(200), (url) => went.push(url));
    expect(went).toEqual([]);
  });

  it('stays on the page offline or when the server is down, so saved tours still open', async () => {
    const went: string[] = [];
    await requireAccount((async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch, (url) => went.push(url));
    await requireAccount(answer(502), (url) => went.push(url));
    expect(went).toEqual([]);
  });

  it('guest mode: a refused new guest shows the server message and never the sign-in page', async () => {
    const went: string[] = [];
    const messages: string[] = [];
    const listen = (event: Event) => messages.push(String((event as CustomEvent).detail));
    const target = new EventTarget();
    Object.assign(globalThis, { window: target });
    target.addEventListener(GUEST_LIMIT, listen);
    const refused = (async () => new Response(JSON.stringify({ error: 'guest-limit', message: 'Too many new visitors from this network right now. Please try again in a few minutes.' }), { status: 429 })) as typeof fetch;
    expect(await requireAccount(refused, (url) => went.push(url))).toBeNull();
    Reflect.deleteProperty(globalThis, 'window');
    expect(went).toEqual([]);
    expect(messages).toEqual(['Too many new visitors from this network right now. Please try again in a few minutes.']);
  });
});
