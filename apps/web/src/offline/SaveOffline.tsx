import { Popover } from 'radix-ui';
import type { SeasonalOutlook } from '@wander/forecast';
import { isAccountRoute } from '../planning/client.ts';
import { prepareDownloadMap, type DownloadMap } from './map-download.ts';
import type { Tour } from '@wander/contracts';
import { useState } from 'react';
import { cancelDownload, openTour, saveBuiltTour } from './client.ts';
import { useOfflineValue } from './ui/useOffline.ts';

export const offlineMapHash = (id: string) => `#karte/${encodeURIComponent(id)}/offline`;

export function ActionIcon({ kind }: { kind: 'save' | 'download' | 'start' }) {
  const paths = {
    save: 'M6 3.5h12v17l-6-4-6 4z',
    download: 'M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3',
    start: 'm4 10 16-6-6 16-2-8z',
  };
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}

type Transfer = { kind: 'idle' | 'preparing' | 'saving' } | { kind: 'review'; map: DownloadMap } | { kind: 'failed'; message: string };

export function SaveOffline({ tour, ready, seasonal, saved, onSave }: {
  tour: Tour; ready: boolean; seasonal?: SeasonalOutlook | undefined; saved: boolean; onSave(): Promise<void>;
}) {
  const [transfer, setTransfer] = useState<Transfer>({ kind: 'idle' });
  const [open, setOpen] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const row = useOfflineValue(() => openTour(tour.id), [tour.id]);
  const account = isAccountRoute(tour.id);
  const downloaded = row.value?.health.state === 'complete' &&
    row.value.entry.active?.manifest.assets.some(({ path }) => path === 'map.json');
  const busy = transfer.kind === 'preparing' || transfer.kind === 'saving';

  const save = async (map?: DownloadMap) => {
    try {
      if (!map) {
        setTransfer({ kind: 'preparing' });
        setTransfer({ kind: 'review', map: await prepareDownloadMap(tour) });
        return;
      }
      setTransfer({ kind: 'saving' });
      if (account && !saved) await onSave();
      const result = await saveBuiltTour(tour, map, seasonal);
      if (result.status === 'failed') throw new Error(result.reason === 'quota' ? 'Zu wenig freier Speicher für die Offline-Karte.' : 'Der Download wurde nicht abgeschlossen.');
      setTransfer({ kind: 'idle' });
      setOpen(false);
    } catch (error) {
      setTransfer({ kind: 'failed', message: error instanceof Error ? error.message : 'Der Download ist fehlgeschlagen.' });
    }
  };

  const saveAccount = async () => {
    setSavingAccount(true);
    try {
      await onSave();
      setOpen(false);
    } catch (error) {
      setTransfer({ kind: 'failed', message: error instanceof Error ? error.message : 'Speichern fehlgeschlagen.' });
      setOpen(true);
    } finally {
      setSavingAccount(false);
    }
  };

  return (
    <>
      {account && !saved && <button className="save-offline" type="button" disabled={savingAccount || busy} onClick={() => void saveAccount()}>
        <ActionIcon kind="save" /> {savingAccount ? 'Speichert …' : 'Speichern'}
      </button>}
      <Popover.Root open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
        <Popover.Trigger className="save-offline save-options-trigger" type="button" aria-label={saved ? 'Gespeichert, Speicheroptionen' : 'Speicheroptionen'}>
          {saved ? 'Gespeichert' : <ActionIcon kind="download" />} <span aria-hidden="true">⌄</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="panel popover tour-save-menu" align="end" sideOffset={8}>
            {downloaded && <a className="segment" href={offlineMapHash(tour.id)}>Offline-Karte öffnen</a>}
            {transfer.kind === 'review' ? (
              <>
                <p>{transfer.map.tiles.length} Kartenkacheln · bis {Math.ceil(transfer.map.maxBytes / 1024 ** 2)} MB</p>
                <button className="segment" type="button" onClick={() => void save(transfer.map)}>Jetzt herunterladen</button>
                <button className="segment" type="button" onClick={() => setTransfer({ kind: 'idle' })}>Zurück</button>
              </>
            ) : <button className="segment" type="button" disabled={!ready || busy || savingAccount} onClick={() => void save()}>
              <ActionIcon kind="download" /> {busy ? 'Download läuft …' : downloaded ? 'Download aktualisieren' : 'Offline herunterladen'}
            </button>}
            {!ready && <p>Tourbedingungen werden noch geladen.</p>}
            {transfer.kind === 'saving' && <button className="segment" type="button" onClick={() => cancelDownload(tour.id)}>Abbrechen</button>}
            {transfer.kind === 'failed' && <p role="alert">{transfer.message}</p>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {downloaded && <a className="save-offline save-offline--done" href={offlineMapHash(tour.id)} data-testid="saved-offline"><ActionIcon kind="download" /> Heruntergeladen</a>}
    </>
  );
}
