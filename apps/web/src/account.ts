import { useEffect, useState } from 'react';
import { rememberGuest, reportGuestLimit } from './handoff/guest-session.ts';

const LOCAL_ACCOUNT = 'wander.account.v1';

function rememberAccount(id?: string): void {
  try {
    if (id) localStorage.setItem(LOCAL_ACCOUNT, id);
    else localStorage.removeItem(LOCAL_ACCOUNT);
  } catch { /* Storage may be disabled. */ }
}

export const clearLocalAccount = () => rememberAccount();

export interface Account {
  id: string;
  email: string;
  /** guest-mode: a guest account made for this visit (no password). */
  guest?: boolean;
}

/**
 * user-accounts: asks who is signed in and sends a visitor without a session
 * to the sign-in page. Only an explicit 401 redirects. Without network or
 * server (airplane mode, API down) the app keeps running, so saved tours open.
 */
export async function requireAccount(
  fetchImpl: typeof fetch = fetch,
  go: (url: string) => void = (url) => location.assign(url),
): Promise<Account | null> {
  let response: Response;
  try {
    response = await fetchImpl('/api/auth/session', { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(4000) });
  } catch {
    return null;
  }
  if (response.status === 401) {
    clearLocalAccount();
    go('/api/auth/login');
    return null;
  }
  // guest-mode: the network made too many new guests; say so instead of sending the visitor to a sign-in
  if (response.status === 429) {
    await reportGuestLimit(response);
    return null;
  }
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as { user?: Account };
    if (body.user?.id) rememberAccount(body.user.id);
    rememberGuest(body.user?.guest === true);
    return body.user ?? null;
  } catch {
    return null;
  }
}

let pending: Promise<Account | null> | undefined;
export const loadAccount = () => pending ??= requireAccount().then((account) => {
  if (!account) pending = undefined;
  return account;
});

/** The account this device signed in with last, without asking the server. */
export function rememberedAccountId(): string | undefined {
  try {
    return localStorage.getItem(LOCAL_ACCOUNT) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function localAccountId(): Promise<string | undefined> {
  const account = globalThis.navigator?.onLine === false ? null : await loadAccount();
  if (account) return account.id;
  return rememberedAccountId();
}

/** The signed-in account, asked once per page load. Null offline or while loading. */
export function useAccount(): Account | null {
  const [account, setAccount] = useState<Account | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => void loadAccount().then((found) => live && setAccount(found));
    refresh();
    window.addEventListener('online', refresh);
    return () => {
      live = false;
      window.removeEventListener('online', refresh);
    };
  }, []);
  return account;
}
