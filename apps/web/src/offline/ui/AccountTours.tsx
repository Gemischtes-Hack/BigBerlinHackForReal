import { useEffect, useState } from 'react';
import type { AccountTourSummary } from '@wander/planning';
import { useAccount } from '../../account.ts';
import { deleteAccountTour, importAccountTour, listAccountTours, saveAccountTour } from '../../planning/client.ts';
import { forgetPlannedTour, legacyBrowserTours, mapHash } from '../../tour/planned.ts';
import { removeTour } from '../client.ts';

export function AccountTours({ downloads, online, onListed }: { downloads: ReadonlySet<string>; online: boolean; onListed: (ids: Set<string>) => void }) {
  const account = useAccount();
  const [tours, setTours] = useState<AccountTourSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<string>();
  const [importing, setImporting] = useState<string>();
  useEffect(() => {
    onListed(new Set(account && online ? tours.map(({ id }) => id) : []));
  }, [account, online, onListed, tours]);
  useEffect(() => {
    if (!account || !online) return;
    let active = true;
    void listAccountTours().then((page) => {
      if (active) {
        setTours(page.tours);
        setNext(page.next);
        setError(undefined);
      }
    }).catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [account, online]);
  if (!account || !online) return null;

  const update = async (id: string, action: 'save' | 'delete' | 'delete-both') => {
    try {
      if (action === 'save') {
        await saveAccountTour(id);
        setTours((rows) => rows.map((row) => row.id === id ? { ...row, savedAt: row.savedAt ?? new Date().toISOString() } : row));
      } else {
        await deleteAccountTour(id);
        forgetPlannedTour(id);
        setTours((rows) => rows.filter((row) => row.id !== id));
        setConfirm(undefined);
        if (action === 'delete-both') await removeTour(id);
      }
      setError(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Tour konnte nicht geändert werden.');
    }
  };

  return <section aria-labelledby="account-tours">
    <h2 id="account-tours">Im Konto</h2>
    {error && <p role="alert">{error}</p>}
    {legacyBrowserTours().length > 0 && <details>
      <summary>Touren aus diesem Browser übernehmen</summary>
      <p>Nur ausgewählte Touren werden in dieses Konto übertragen. Lokale Downloads bleiben auf diesem Gerät.</p>
      <ul>{legacyBrowserTours().map((tour) => <li key={tour.id}>
        {tour.title}{' '}
        <button className="button button--quiet" type="button" disabled={Boolean(importing)} onClick={() => {
          setImporting(tour.id);
          void importAccountTour(tour).then(({ id }) => { location.hash = mapHash(id); })
            .catch((failure: Error) => setError(failure.message)).finally(() => setImporting(undefined));
        }}>In mein Konto übernehmen</button>
      </li>)}</ul>
    </details>}
    <ul className="cards">
      {tours.map((tour) => <li className="card" key={tour.id}>
        <h3><a href={mapHash(tour.id)}>{tour.title}</a></h3>
        <p className="meta">{tour.savedAt ? 'Gespeichert' : 'Generiert'}{downloads.has(tour.id) && <> · <a href={`#/tour/${tour.id}`}>Auf diesem Gerät verfügbar</a></>}</p>
        {downloads.has(tour.id) && <button type="button" className="button button--quiet" onClick={() => {
          void removeTour(tour.id).catch(() => setError('Download konnte nicht entfernt werden.'));
        }}>Download entfernen</button>}
        {!tour.savedAt && <button type="button" className="button button--quiet" onClick={() => void update(tour.id, 'save')}>Im Konto speichern</button>}
        {confirm === tour.id ? <div className="confirm">
          <button type="button" className="button button--danger" onClick={() => void update(tour.id, 'delete')}>Aus dem Konto löschen</button>
          {downloads.has(tour.id) && <button type="button" className="button button--danger" onClick={() => void update(tour.id, 'delete-both')}>Auch Download entfernen</button>}
          <button type="button" className="button button--quiet" onClick={() => setConfirm(undefined)}>Abbrechen</button>
        </div> : <button type="button" className="button button--quiet" onClick={() => setConfirm(tour.id)}>Löschen …</button>}
      </li>)}
    </ul>
    {next !== null && <button type="button" className="button button--quiet" onClick={() => {
      void listAccountTours(next).then((page) => {
        setTours((previous) => [...new Map([...previous, ...page.tours].map((row) => [row.id, row])).values()]);
        setNext(page.next);
      }).catch((failure: Error) => setError(failure.message));
    }}>Weitere Touren laden</button>}
  </section>;
}
