import { useEffect, useState } from 'react';

/**
 * guest-mode: a guest session that ends (or cannot start because the network
 * made too many guests) is not an "ended sign-in". A lapsed guest simply gets
 * a new one; a refused one shows the server's message.
 */
export const GUEST_LIMIT = 'wander:guest-limit';
const GUEST_FLAG = 'wander.account.guest';

export function rememberGuest(guest: boolean): void {
  try {
    if (guest) localStorage.setItem(GUEST_FLAG, '1');
    else localStorage.removeItem(GUEST_FLAG);
  } catch { /* Storage may be disabled. */ }
}

export function wasGuest(): boolean {
  try {
    return localStorage.getItem(GUEST_FLAG) === '1';
  } catch {
    return false;
  }
}

/** Reads the message of a refused guest (429) and tells the shell. */
export async function reportGuestLimit(response: Response): Promise<void> {
  let message = 'Too many new visitors from this network right now. Please try again in a few minutes.';
  try {
    const body = (await response.clone().json()) as { message?: unknown };
    if (typeof body.message === 'string') message = body.message;
  } catch { /* keep the default */ }
  window.dispatchEvent(new CustomEvent(GUEST_LIMIT, { detail: message }));
}

/** Asks for a session again; the server makes a new guest when the old one has lapsed. */
export async function renewGuest(): Promise<boolean> {
  try {
    const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 429) await reportGuestLimit(response);
    return response.ok;
  } catch {
    return false;
  }
}

/** The message while a new guest was refused; cleared once a session works again. */
export function useGuestLimit(): string | null {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const onLimit = (event: Event) => setMessage(String((event as CustomEvent).detail ?? ''));
    const retry = () => void renewGuest().then((ok) => ok && setMessage(null));
    window.addEventListener(GUEST_LIMIT, onLimit);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener(GUEST_LIMIT, onLimit);
      window.removeEventListener('focus', retry);
    };
  }, []);
  return message;
}
