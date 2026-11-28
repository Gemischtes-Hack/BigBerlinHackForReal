import { describe, expect, it } from 'vitest';
import { requireAccount } from './account.ts';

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
});
