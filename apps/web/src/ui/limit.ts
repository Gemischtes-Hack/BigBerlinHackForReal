import { apiStatusText } from './session.ts';

/** guest-mode: a capped paid call (429) says why in `message`; other errors keep the status text. */
export async function errorText(response: Response): Promise<string> {
  if (response.status === 429) {
    try {
      const body = (await response.clone().json()) as { message?: unknown };
      if (typeof body.message === 'string') return body.message;
    } catch { /* not JSON */ }
  }
  return apiStatusText(response.status);
}
