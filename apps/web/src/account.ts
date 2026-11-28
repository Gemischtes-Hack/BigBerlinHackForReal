/**
 * user-accounts: sends a visitor without a session to the sign-in page.
 * Only an explicit 401 from the API redirects. Without network or server
 * (airplane mode, API down) the app keeps running, so saved tours still open.
 */
export async function requireAccount(fetchImpl: typeof fetch = fetch, go: (url: string) => void = (url) => location.assign(url)): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    return;
  }
  if (response.status === 401) go('/api/auth/login');
}
