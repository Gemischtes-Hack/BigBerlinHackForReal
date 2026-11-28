import { useEffect, useState } from 'react';

export interface Account {
  id: string;
  email: string;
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
    response = await fetchImpl('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    return null;
  }
  if (response.status === 401) {
    go('/api/auth/login');
    return null;
  }
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as { user?: Account };
    return body.user ?? null;
  } catch {
    return null;
  }
}

let pending: Promise<Account | null> | undefined;

/** The signed-in account, asked once per page load. Null offline or while loading. */
export function useAccount(): Account | null {
  const [account, setAccount] = useState<Account | null>(null);
  useEffect(() => {
    let live = true;
    pending ??= requireAccount();
    void pending.then((found) => live && setAccount(found));
    return () => {
      live = false;
    };
  }, []);
  return account;
}
