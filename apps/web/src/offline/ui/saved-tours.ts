import { useEffect, useState } from 'react';
import type { AccountTourSummary } from '@wander/planning';
import { localAccountId } from '../../account.ts';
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

export function useSavedAccountTours(online: boolean) {
  const [tours, setTours] = useState<AccountTourSummary[]>([]);
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((previous) => previous + 1);
    window.addEventListener(SAVED_TOURS_CHANGED, refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(SAVED_TOURS_CHANGED, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const owner = await localAccountId();
      if (!active) return;
      if (!owner) {
        setTours([]);
        return;
      }
      const key = `wander.saved-index.${owner}`;
      try {
        const cached = JSON.parse(localStorage.getItem(key) ?? '[]') as AccountTourSummary[];
        if (Array.isArray(cached)) setTours(cached);
      } catch { /* Continue with the network request. */ }
      if (!online) return;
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
        setError(undefined);
        try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* Pack data remains available. */ }
      } catch {
        if (active) setError('Die Kontotouren konnten gerade nicht aktualisiert werden.');
      }
    };
    void load();
    return () => { active = false; };
  }, [online, revision]);
  return { tours, error };
}
