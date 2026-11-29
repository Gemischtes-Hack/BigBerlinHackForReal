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
  network: 'Connection lost or server unreachable.',
  quota: 'Not enough storage on the device.',
  integrity: 'Downloaded data is damaged: the checksum does not match.',
  'invalid-manifest': 'The tour pack does not match this app version.',
  rights: 'Offline use is not confirmed for one source in this pack.',
  aborted: 'Download cancelled.',
  interrupted: 'The download was interrupted because the app was closed.',
  storage: 'The device could not store the data.',
};

function useInstallCatalogTour() {
  const startNotice = useStartNotice();
  return async (tour: CatalogTour, origin: SaveRequest['origin'], updating: boolean) => {
    if (isRunning(tour.tourId)) return;
    const finish = startNotice(updating ? 'Updating offline map …' : 'Loading offline map …');
    try {
      const result = await saveTour(saveRequestFor(tour, origin));
      if (result.status === 'failed') finish(REASON_TEXT[result.reason], 'error');
      else if (result.status === 'up-to-date') finish('Offline map is already up to date');
      else finish(updating ? 'Offline map updated' : 'Download complete');
    } catch {
      finish('The offline map could not be saved.', 'error');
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
        Cancel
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
        <summary>Download details</summary>
        <p>
          {entry.active ? 'Loading update' : 'Saving tour'}
          {total ? `: ${formatBytes(done)} of ${formatBytes(total)}` : ' …'}
        </p>
        {total ? <progress max={total} value={done} aria-label="Download progress" /> : null}
        <button type="button" className="button button--quiet" onClick={() => cancelDownload(entry.tourId)}>
          Cancel
        </button>
      </details>
    );
  }

  if (transfer.state === 'downloading') {
    return (
      <div className="notice" role="status">
        <p>A download is running in another window.</p>
      </div>
    );
  }

  const reason = transfer.reason ?? 'network';
  return (
    <div className="notice notice--caution" role="status" data-testid="transfer-incomplete" data-reason={reason}>
      <p>
        <strong>{entry.active ? 'Update incomplete.' : 'Download incomplete.'}</strong> {REASON_TEXT[reason]}
        {transfer.explanation ? ` ${transfer.explanation}` : ''}
      </p>
      <p>
        {entry.active
          ? `The complete version from ${formatInstant(entry.active.installedAt)} still opens.`
          : 'This tour is not available offline yet.'}
      </p>
      <p className="meta">
        Stopped {formatInstant(transfer.updatedAt)}
        {transfer.bytesTotal ? ` at ${formatBytes(transfer.bytesDone)} of ${formatBytes(transfer.bytesTotal)}` : ''}
        {transfer.manifest ? ` · incomplete pack version ${transfer.manifest.packVersion}` : ''}
        {transfer.failedAssetPath ? ` · file ${transfer.failedAssetPath}` : ''}
        {reason === 'quota' && transfer.availableBytes !== undefined ? ` · free per device: ${formatBytes(transfer.availableBytes)}` : ''}
      </p>
      <div className="actions">
        {catalogTour ? (
          <button
            type="button"
            className="button"
            data-testid="retry"
            onClick={() => void install(catalogTour, entry.origin, Boolean(entry.active))}
          >
            Try again
          </button>
        ) : null}
        <button type="button" className="button button--quiet" data-testid="discard" onClick={() => void dropTransfer(entry.tourId)}>
          Discard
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
            <span className="tag tag--ok">{health.state === 'complete' ? hasMap ? 'Downloaded' : 'Tour file saved' : 'Download incomplete'}</span>
          </p>
          <p className="meta">
            Saved {formatInstant(active.installedAt)} · Data from {formatInstant(active.manifest.createdAt)} · {formatBytes(active.manifest.totalBytes)} ·
            Pack version {active.manifest.packVersion}
          </p>
          {health.state === 'damaged' ? (
            <p className="notice notice--hazard" role="alert" data-testid="damaged">
              {health.missing.length} files of this tour are missing on the device. {online ? 'Please save again.' : 'Saving again needs a connection.'}
            </p>
          ) : null}
          {health.state === 'complete' && health.missingOptional.length > 0 ? (
            <p className="notice notice--caution" role="status" data-testid="optional-missing">
              {health.missingOptional.length} optional files are missing on the device. The tour still opens.
            </p>
          ) : null}
        </>
      ) : null}

      <TransferNotice row={row} catalogTour={catalogTour} />

      <div className="actions">
        {(health.state === 'complete' || accountRoute && online) && <a className="button button--primary" href={fieldHash(entry.tourId)}><ActionIcon kind="start" /> Start</a>}
        {accountRoute && online && <a className="button" href={mapHash(entry.tourId)}>View tour</a>}
        {active ? (
          <a className="tour-offline-link" href={offlineMapHash(entry.tourId)} data-testid="open">
            <ActionIcon kind="map" /> {hasMap ? 'View offline map' : 'View offline details'}
          </a>
        ) : null}
        {active && catalogTour && online && !busy && entry.transfer?.state !== 'failed' ? (
          <button type="button" className="download-icon" data-testid="refresh" aria-label="Update download" title="Update download"
            onClick={() => void install(catalogTour, entry.origin, true)}><ActionIcon kind="update" /></button>
        ) : null}
        {accountRoute ? <DownloadAction tourId={entry.tourId} accountChangedAt={changedAt} /> : active && !busy ? (
          <ConfirmButton label="Remove download" confirmLabel="Delete from device" onConfirm={() => void removeTour(entry.tourId)} testId="delete" />
        ) : null}
      </div>
      <div className="actions">
        {accountRoute && <SavedTourSuppliesButton routeId={entry.tourId} title={entry.title} online={online} />}
        {active && <SavedTourBriefingButton tourId={entry.tourId} title={entry.title} />}
      </div>
      {account && online && <details className="tour-library-manage">
        <summary>Manage</summary>
        <ConfirmButton label="Delete tour" confirmLabel="Delete tour" onConfirm={deleteAccount} />
      </details>}
      {updateAvailable && !entry.transfer ? <p className="meta">Newer data available: {formatInstant(catalogTour.createdAt)}.</p> : null}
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
        <h2 id="saved-heading">Saved tours</h2>
        {saved.error && <p role="status" className="notice">{saved.error}</p>}
        {failure && <p role="alert" className="notice notice--hazard">{failure}</p>}
        {library.error ? (
          <p className="notice notice--hazard" role="alert">
            The library could not be read: {library.error}
          </p>
        ) : null}
        {!ready ? <p className="empty" role="status">Loading tours …</p> : null}
        {ready && merged.length === 0 && !library.error ? (
          <p className="empty" data-testid="library-empty">
            No tour saved yet.
          </p>
        ) : null}
        <ul className="cards" data-testid="library">
          {merged.map(({ id, title, account, pack }) => pack
            ? <SavedTour key={id} row={pack} catalogTour={catalogById.get(id)} online={online} account={Boolean(account)} changedAt={account?.settingsUpdatedAt} deleteAccount={() => deleteSaved(id)} />
            : <li className="card" key={id}>
                <h3>{title}</h3>
                {online ? <>
                  <div className="actions">
                    <a className="button button--primary" href={fieldHash(id)}><ActionIcon kind="start" /> Start</a>
                    <a className="button" href={mapHash(id)}>View tour</a>
                    <DownloadAction tourId={id} />
                  </div>
                  <div className="actions">
                    <SavedTourSuppliesButton routeId={id} title={title} online={online} />
                    <SavedTourBriefingButton tourId={id} title={title} />
                  </div>
                  <details className="tour-library-manage">
                    <summary>Manage</summary>
                    <ConfirmButton label="Delete tour" confirmLabel="Delete tour" onConfirm={() => deleteSaved(id)} />
                  </details>
                </> : <p className="meta">This tour needs a connection.</p>}
              </li>)}
        </ul>
      </section>

      {ready && <>
      <details className="example-tours">
        <summary>Example tours</summary>
        {catalog.error ? (
          <p className="notice" role="status" data-testid="catalog-unreachable">
            The catalogue is unreachable right now. Saved tours stay available.
          </p>
        ) : null}
        {!catalog.error && !catalog.loading && notSaved.length === 0 ? <p className="empty">All prepared tours are saved.</p> : null}
        <ul className="cards" data-testid="catalog">
          <li className="card" data-testid="catalog-kesch-demo">
            <h3>Kesch-Trek demo: Flüelapass → Preda</h3>
            <p className="meta">Three-day trek with real data, ready on the trail without a download.</p>
            <div className="actions">
              <a className="button button--primary" href={fieldHash('kesch')}><ActionIcon kind="start" /> Open the Kesch-Trek demo</a>
            </div>
          </li>
          {catalog.error
            ? null
            : notSaved.map((tour) => (
                <li className="card" key={tour.tourId} data-testid={`catalog-${tour.tourId}`}>
                  <h3>{tour.title}</h3>
                  <p className="meta">
                    {tour.distanceM !== undefined ? `${formatKm(tour.distanceM)} · ` : ''}
                    {tour.ascentM !== undefined ? `↑ ${formatMetres(tour.ascentM)} · ` : ''}
                    {formatBytes(tour.bytes)} · Data from {formatInstant(tour.createdAt)}
                  </p>
                  {tour.synthetic ? <p className="meta">Synthetic example, not for navigation.</p> : null}
                  <div className="actions">
                    <button
                      type="button"
                      className="button button--primary"
                      data-testid="save"
                      onClick={() => void install(tour, 'prepared', false)}
                    >
                      Save for the trail
                    </button>
                  </div>
                </li>
              ))}
        </ul>
      </details>

      <section aria-labelledby="storage-heading">
        <h2 id="storage-heading">Storage</h2>
        <p className="meta" data-testid="storage">
          {device.value?.usageBytes !== undefined && device.value.quotaBytes !== undefined
            ? `Using ${formatBytes(device.value.usageBytes)} of the ${formatBytes(device.value.quotaBytes)} the browser allows this app.`
            : 'This browser does not report storage figures.'}{' '}
          {device.value?.persisted === true
            ? 'The browser has promised not to remove saved tours on its own.'
            : 'The browser may remove saved tours when space runs low.'}
        </p>
        <p className="meta">Downloaded tours open on this device without a connection.</p>
        {rows.length > 0 ? (
          <div className="actions">
            <ConfirmButton label="Delete all offline data" confirmLabel="Delete all from device" onConfirm={() => void removeAllTours()} testId="delete-all" />
          </div>
        ) : null}
      </section>
      </>}
    </main>
  );
}
