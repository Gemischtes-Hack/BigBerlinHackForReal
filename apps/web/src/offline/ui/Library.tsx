import { ActionIcon, DownloadAction, offlineMapHash } from '../SaveOffline.tsx';
import { useState } from 'react';
import { useStartNotice } from '../../ui/Notifications.tsx';
import { SavedTourSuppliesButton } from '../../supplies/SuppliesDialog.tsx';
import { SavedTourBriefingButton } from '../../briefing/BriefingPanel.tsx';
import { fieldHash, mergeSavedTours, useSavedAccountTours } from './saved-tours.ts';
import { deleteAccountTour, isAccountRoute } from '../../planning/client.ts';
import { forgetPlannedTour, mapHash } from '../../tour/planned.ts';

import type { TransferReason } from '@wander/offline';

import {
  cancelDownload,
  dropTransfer,
  getProgress,
  isRunning,
  loadCatalog,
  loadLibrary,
  readDeviceState,
  removeAllTours,
  removeTour,
  saveRequestFor,
  saveTour,
} from '../client.ts';
import type { CatalogTour, LibraryRow, SaveRequest } from '../client.ts';
import { formatBytes, formatInstant, formatKm, formatMetres } from './format.ts';
import { useOfflineValue, useOnline } from './useOffline.ts';

export const REASON_TEXT: Record<TransferReason, string> = {
  network: 'Verbindung unterbrochen oder Server nicht erreichbar.',
  quota: 'Zu wenig Speicherplatz auf dem Gerät.',
  integrity: 'Heruntergeladene Daten sind beschädigt, die Prüfsumme stimmt nicht.',
  'invalid-manifest': 'Das Tourpaket passt nicht zu dieser App-Version.',
  rights: 'Für eine Quelle dieses Pakets ist die Offline-Nutzung nicht bestätigt.',
  aborted: 'Download abgebrochen.',
  interrupted: 'Der Download wurde durch Schließen der App unterbrochen.',
  storage: 'Das Gerät konnte die Daten nicht speichern.',
};

function useInstallCatalogTour() {
  const startNotice = useStartNotice();
  return async (tour: CatalogTour, origin: SaveRequest['origin'], updating: boolean) => {
    if (isRunning(tour.tourId)) return;
    const finish = startNotice(updating ? 'Offline-Karte wird aktualisiert …' : 'Offline-Karte wird geladen …');
    try {
      const result = await saveTour(saveRequestFor(tour, origin));
      if (result.status === 'failed') finish(REASON_TEXT[result.reason], 'error');
      else if (result.status === 'up-to-date') finish('Offline-Karte ist bereits aktuell');
      else finish(updating ? 'Offline-Karte aktualisiert' : 'Download abgeschlossen');
    } catch {
      finish('Die Offline-Karte konnte nicht gespeichert werden.', 'error');
    }
  };
}

function ConfirmButton({ label, confirmLabel, onConfirm, testId }: { label: string; confirmLabel: string; onConfirm: () => void; testId?: string }) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return (
      <button type="button" className="button button--quiet" onClick={() => setArmed(true)} data-testid={testId}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={label}>
      <button type="button" className="button button--danger" onClick={onConfirm} data-testid={testId ? `${testId}-confirm` : undefined}>
        {confirmLabel}
      </button>
      <button type="button" className="button button--quiet" onClick={() => setArmed(false)}>
        Abbrechen
      </button>
    </span>
  );
}

function TransferNotice({ row, catalogTour }: { row: LibraryRow; catalogTour: CatalogTour | undefined }) {
  const install = useInstallCatalogTour();
  const { entry } = row;
  const transfer = entry.transfer;
  if (!transfer) return null;
  const running = isRunning(entry.tourId);
  const progress = getProgress(entry.tourId);

  if (transfer.state === 'downloading' && running) {
    const done = progress?.bytesDone ?? transfer.bytesDone;
    const total = progress?.bytesTotal ?? transfer.bytesTotal;
    return (
      <details className="notice" data-testid="transfer-running">
        <summary>Download-Details</summary>
        <p>
          {entry.active ? 'Aktualisierung wird geladen' : 'Tour wird gespeichert'}
          {total ? `: ${formatBytes(done)} von ${formatBytes(total)}` : ' …'}
        </p>
        {total ? <progress max={total} value={done} aria-label="Fortschritt des Downloads" /> : null}
        <button type="button" className="button button--quiet" onClick={() => cancelDownload(entry.tourId)}>
          Abbrechen
        </button>
      </details>
    );
  }

  if (transfer.state === 'downloading') {
    return (
      <div className="notice" role="status">
        <p>Ein Download läuft in einem anderen Fenster.</p>
      </div>
    );
  }

  const reason = transfer.reason ?? 'network';
  return (
    <div className="notice notice--caution" role="status" data-testid="transfer-incomplete" data-reason={reason}>
      <p>
        <strong>{entry.active ? 'Aktualisierung unvollständig.' : 'Download unvollständig.'}</strong> {REASON_TEXT[reason]}
        {transfer.explanation ? ` ${transfer.explanation}` : ''}
      </p>
      <p>
        {entry.active
          ? `Geöffnet wird weiterhin die vollständige Version vom ${formatInstant(entry.active.installedAt)}.`
          : 'Diese Tour ist noch nicht offline verfügbar.'}
      </p>
      <p className="meta">
        Abgebrochen {formatInstant(transfer.updatedAt)}
        {transfer.bytesTotal ? ` bei ${formatBytes(transfer.bytesDone)} von ${formatBytes(transfer.bytesTotal)}` : ''}
        {transfer.manifest ? ` · unvollständige Paketversion ${transfer.manifest.packVersion}` : ''}
        {transfer.failedAssetPath ? ` · Datei ${transfer.failedAssetPath}` : ''}
        {reason === 'quota' && transfer.availableBytes !== undefined ? ` · frei laut Gerät: ${formatBytes(transfer.availableBytes)}` : ''}
      </p>
      <div className="actions">
        {catalogTour ? (
          <button
            type="button"
            className="button"
            data-testid="retry"
            onClick={() => void install(catalogTour, entry.origin, Boolean(entry.active))}
          >
            Erneut versuchen
          </button>
        ) : null}
        <button type="button" className="button button--quiet" data-testid="discard" onClick={() => void dropTransfer(entry.tourId)}>
          Verwerfen
        </button>
      </div>
    </div>
  );
}

function SavedTour({ row, catalogTour, online, account, changedAt, deleteAccount }: { row: LibraryRow; catalogTour: CatalogTour | undefined; online: boolean; account: boolean; changedAt?: string | null | undefined; deleteAccount: () => void }) {
  const install = useInstallCatalogTour();
  const { entry, health } = row;
  const active = entry.active;
  const hasMap = active?.manifest.assets.some(({ path }) => path === 'map.json');
  const updateAvailable =
    active && catalogTour && (catalogTour.packId !== active.manifest.packId || catalogTour.packVersion > active.manifest.packVersion);
  const busy = isRunning(entry.tourId);
  const accountRoute = account || isAccountRoute(entry.tourId);

  return (
    <li className="card" data-testid={`saved-${entry.tourId}`} data-version={active?.manifest.packVersion ?? ''} data-health={health.state}>
      <h3>{entry.title}</h3>
      {active ? (
        <>
          <p className="meta">
            <span className="tag tag--ok">{health.state === 'complete' ? hasMap ? 'Heruntergeladen' : 'Tourdatei gespeichert' : 'Download unvollständig'}</span>
          </p>
          <p className="meta">
            Gespeichert {formatInstant(active.installedAt)} · Datenstand {formatInstant(active.manifest.createdAt)} · {formatBytes(active.manifest.totalBytes)} ·
            Paketversion {active.manifest.packVersion}
          </p>
          {health.state === 'damaged' ? (
            <p className="notice notice--hazard" role="alert" data-testid="damaged">
              {health.missing.length} Dateien dieser Tour fehlen auf dem Gerät. {online ? 'Bitte erneut speichern.' : 'Erneutes Speichern braucht eine Verbindung.'}
            </p>
          ) : null}
          {health.state === 'complete' && health.missingOptional.length > 0 ? (
            <p className="notice notice--caution" role="status" data-testid="optional-missing">
              {health.missingOptional.length} ergänzende Dateien fehlen auf dem Gerät. Die Tour lässt sich öffnen.
            </p>
          ) : null}
        </>
      ) : null}

      <TransferNotice row={row} catalogTour={catalogTour} />

      <div className="actions">
        {(health.state === 'complete' || accountRoute && online) && <a className="button button--primary" href={fieldHash(entry.tourId)}><ActionIcon kind="start" /> Starten</a>}
        {accountRoute && online && <a className="button" href={mapHash(entry.tourId)}>Tour ansehen</a>}
        {active ? (
          <a className="tour-offline-link" href={offlineMapHash(entry.tourId)} data-testid="open">
            <ActionIcon kind="map" /> {hasMap ? 'Offline-Karte ansehen' : 'Offline-Details ansehen'}
          </a>
        ) : null}
        {active && catalogTour && online && !busy && entry.transfer?.state !== 'failed' ? (
          <button type="button" className="download-icon" data-testid="refresh" aria-label="Download aktualisieren" title="Download aktualisieren"
            onClick={() => void install(catalogTour, entry.origin, true)}><ActionIcon kind="update" /></button>
        ) : null}
        {accountRoute ? <DownloadAction tourId={entry.tourId} accountChangedAt={changedAt} /> : active && !busy ? (
          <ConfirmButton label="Download entfernen" confirmLabel="Vom Gerät löschen" onConfirm={() => void removeTour(entry.tourId)} testId="delete" />
        ) : null}
      </div>
      <div className="actions">
        {accountRoute && <SavedTourSuppliesButton routeId={entry.tourId} title={entry.title} online={online} />}
        {active && <SavedTourBriefingButton tourId={entry.tourId} title={entry.title} />}
      </div>
      {account && online && <details className="tour-library-manage">
        <summary>Verwalten</summary>
        <ConfirmButton label="Tour löschen" confirmLabel="Tour löschen" onConfirm={deleteAccount} />
      </details>}
      {updateAvailable && !entry.transfer ? <p className="meta">Neuer Datenstand verfügbar: {formatInstant(catalogTour.createdAt)}.</p> : null}
    </li>
  );
}

export function Library() {
  const install = useInstallCatalogTour();
  const online = useOnline();
  const library = useOfflineValue(loadLibrary, []);
  const catalog = useOfflineValue(loadCatalog, [online]);
  const device = useOfflineValue(readDeviceState, []);

  const rows = library.value ?? [];
  const saved = useSavedAccountTours(online);
  const merged = mergeSavedTours(saved.tours, rows);
  // The sections below wait for the tour list, so they do not move down when it arrives.
  const ready = saved.settled && !library.loading;
  const [failure, setFailure] = useState<string>();
  const deleteSaved = (id: string) => {
    void deleteAccountTour(id).then(() => {
      forgetPlannedTour(id);
      return removeTour(id);
    }).catch((error: Error) => setFailure(error.message));
  };
  const savedIds = new Set(rows.map((row) => row.entry.tourId));
  const catalogById = new Map((catalog.value ?? []).map((tour) => [tour.tourId, tour]));
  const notSaved = (catalog.value ?? []).filter((tour) => !savedIds.has(tour.tourId));

  return (
    <main className="page">
      <section aria-labelledby="saved-heading">
        <h2 id="saved-heading">Gespeicherte Touren</h2>
        {saved.error && <p role="status" className="notice">{saved.error}</p>}
        {failure && <p role="alert" className="notice notice--hazard">{failure}</p>}
        {library.error ? (
          <p className="notice notice--hazard" role="alert">
            Die Bibliothek konnte nicht gelesen werden: {library.error}
          </p>
        ) : null}
        {!ready ? <p className="empty" role="status">Touren werden geladen …</p> : null}
        {ready && merged.length === 0 && !library.error ? (
          <p className="empty" data-testid="library-empty">
            Noch keine Tour gespeichert.
          </p>
        ) : null}
        <ul className="cards" data-testid="library">
          {merged.map(({ id, title, account, pack }) => pack
            ? <SavedTour key={id} row={pack} catalogTour={catalogById.get(id)} online={online} account={Boolean(account)} changedAt={account?.settingsUpdatedAt} deleteAccount={() => deleteSaved(id)} />
            : <li className="card" key={id}>
                <h3>{title}</h3>
                {online ? <>
                  <div className="actions">
                    <a className="button button--primary" href={fieldHash(id)}><ActionIcon kind="start" /> Starten</a>
                    <a className="button" href={mapHash(id)}>Tour ansehen</a>
                    <DownloadAction tourId={id} />
                  </div>
                  <div className="actions">
                    <SavedTourSuppliesButton routeId={id} title={title} online={online} />
                    <SavedTourBriefingButton tourId={id} title={title} />
                  </div>
                  <details className="tour-library-manage">
                    <summary>Verwalten</summary>
                    <ConfirmButton label="Tour löschen" confirmLabel="Tour löschen" onConfirm={() => deleteSaved(id)} />
                  </details>
                </> : <p className="meta">Für diese Tour ist eine Verbindung nötig.</p>}
              </li>)}
        </ul>
      </section>

      {ready && <>
      <details className="example-tours">
        <summary>Beispieltouren</summary>
        {catalog.error ? (
          <p className="notice" role="status" data-testid="catalog-unreachable">
            Der Katalog ist gerade nicht erreichbar. Gespeicherte Touren bleiben verfügbar.
          </p>
        ) : null}
        {!catalog.error && !catalog.loading && notSaved.length === 0 ? <p className="empty">Alle vorbereiteten Touren sind gespeichert.</p> : null}
        <ul className="cards" data-testid="catalog">
          {catalog.error
            ? null
            : notSaved.map((tour) => (
                <li className="card" key={tour.tourId} data-testid={`catalog-${tour.tourId}`}>
                  <h3>{tour.title}</h3>
                  <p className="meta">
                    {tour.distanceM !== undefined ? `${formatKm(tour.distanceM)} · ` : ''}
                    {tour.ascentM !== undefined ? `↑ ${formatMetres(tour.ascentM)} · ` : ''}
                    {formatBytes(tour.bytes)} · Datenstand {formatInstant(tour.createdAt)}
                  </p>
                  {tour.synthetic ? <p className="meta">Synthetisches Beispiel, nicht zur Navigation.</p> : null}
                  <div className="actions">
                    <button
                      type="button"
                      className="button button--primary"
                      data-testid="save"
                      onClick={() => void install(tour, 'prepared', false)}
                    >
                      Für unterwegs speichern
                    </button>
                  </div>
                </li>
              ))}
        </ul>
      </details>

      <section aria-labelledby="storage-heading">
        <h2 id="storage-heading">Speicher</h2>
        <p className="meta" data-testid="storage">
          {device.value?.usageBytes !== undefined && device.value.quotaBytes !== undefined
            ? `Belegt ${formatBytes(device.value.usageBytes)} von ${formatBytes(device.value.quotaBytes)}, die der Browser dieser App zugesteht.`
            : 'Dieser Browser nennt keine Speicherwerte.'}{' '}
          {device.value?.persisted === true
            ? 'Der Browser hat zugesagt, gespeicherte Touren nicht selbst zu entfernen.'
            : 'Der Browser kann gespeicherte Touren bei Platzmangel entfernen.'}
        </p>
        <p className="meta">Heruntergeladene Touren lassen sich auf diesem Gerät ohne Verbindung öffnen.</p>
        {rows.length > 0 ? (
          <div className="actions">
            <ConfirmButton label="Alle Offline-Daten löschen" confirmLabel="Alles vom Gerät löschen" onConfirm={() => void removeAllTours()} testId="delete-all" />
          </div>
        ) : null}
      </section>
      </>}
    </main>
  );
}
