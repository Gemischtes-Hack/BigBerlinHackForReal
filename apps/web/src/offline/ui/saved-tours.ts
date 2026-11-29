import { useEffect, useState } from 'react';
import type { AccountTourSummary } from '@wander/planning';
import { localAccountId, rememberedAccountId } from '../../account.ts';
import { listAccountTours, SAVED_TOURS_CHANGED } from '../../planning/client.ts';
import type { LibraryRow } from '../client.ts';

export const fieldHash = (id: string) => `#/unterwegs/${encodeURIComponent(id)}`;

export interface SavedTourEntry {
  id: string;
  title: string;
  account?: AccountTourSummary;
  pack?: LibraryRow;
}

export function mergeSavedTours(accountTours: readonly AccountTourSummary[], deviceTours: readonly LibraryRow[]): SavedTourEntry[] {
  const merged = new Map<string, SavedTourEntry>();
  for (const account of accountTours) merged.set(account.id, { id: account.id, title: account.title, account });
  for (const pack of deviceTours) {
    const { tourId: id, title } = pack.entry;
    const existing = merged.get(id);
    merged.set(id, { ...(existing ?? { id, title }), pack });
  }
  return [...merged.values()];
}

/** The index stored by the last visit, so a returning account sees its tours at once. */
function cachedIndex(owner: string | undefined): AccountTourSummary[] | undefined {
  if (!owner) return undefined;
  try {
    const cached = JSON.parse(localStorage.getItem(`wander.saved-index.${owner}`) ?? 'null') as unknown;
    return Array.isArray(cached) ? cached as AccountTourSummary[] : undefined;
  } catch {
    return undefined;
  }
}

export function useSavedAccountTours(online: boolean) {
  const [initial] = useState(() => cachedIndex(rememberedAccountId()));
  const [tours, setTours] = useState<AccountTourSummary[]>(initial ?? []);
  // False until the list is known from this device or the server, so the page can keep its place until then.
  const [settled, setSettled] = useState(initial !== undefined);
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((previous) => previous + 1);
    // a phone switching back to the tab reports visibility, not always focus
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener(SAVED_TOURS_CHANGED, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener(SAVED_TOURS_CHANGED, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const owner = await localAccountId();
      if (!active) return;
      if (!owner) {
        setTours([]);
        setSettled(true);
        return;
      }
      const key = `wander.saved-index.${owner}`;
      const cached = cachedIndex(owner);
      if (cached) {
        setTours(cached);
        setSettled(true);
      }
      if (!online) {
        setSettled(true);
        return;
      }
      try {
        const saved: AccountTourSummary[] = [];
        let offset: number | null = 0;
        while (offset !== null && active) {
          const page = await listAccountTours(offset, true);
          saved.push(...page.tours.filter((tour) => tour.savedAt));
          offset = page.next;
        }
        if (!active) return;
        setTours(saved);
        setSettled(true);
        setError(undefined);
        try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* Pack data remains available. */ }
      } catch {
        if (!active) return;
        setError('Die Kontotouren konnten gerade nicht aktualisiert werden.');
        setSettled(true);
      }
    };
    void load();
    return () => { active = false; };
  }, [online, revision]);
  return { tours, error, settled };
}
