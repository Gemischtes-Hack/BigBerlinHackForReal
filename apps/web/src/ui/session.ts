import { useEffect, useState } from 'react';
import { renewGuest, wasGuest } from '../handoff/guest-session.ts';

/** Dispatched on window when the API answers 401: the sign-in has ended while the app was open. */
export const SESSION_EXPIRED = 'wander:session-expired';

/** The text for an API status in messages; a 401 is an ended sign-in, not a technical fault. */
export const apiStatusText = (status: number): string => (status === 401 ? 'Anmeldung abgelaufen' : `API ${status}`);

const isApi = (url: URL) => url.origin === location.origin && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/');

/**
 * Notices a 401 from any API request. Requests keep their own answers; the
 * shell only offers to sign in again, without leaving the current screen.
 */
export function watchSession(): void {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await original(input, init);
    if (response.status === 401) {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (isApi(url)) window.dispatchEvent(new Event(SESSION_EXPIRED));
    }
    return response;
  };
}

/** True after a 401, until the session works again (checked when the window regains focus). */
export function useSessionExpired(): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    // guest-mode: a lapsed guest gets a new guest instead of a sign-in prompt
    const onExpired = () => (wasGuest() ? void renewGuest() : setExpired(true));
    const recheck = () => {
      void fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
        .then((response) => { if (response.ok) setExpired(false); })
        .catch(() => undefined);
    };
    window.addEventListener(SESSION_EXPIRED, onExpired);
    window.addEventListener('focus', recheck);
    return () => {
      window.removeEventListener(SESSION_EXPIRED, onExpired);
      window.removeEventListener('focus', recheck);
    };
  }, []);
  return expired;
}
