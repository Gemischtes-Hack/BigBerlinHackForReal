import { FORECAST_HORIZON_DAYS, type SeasonalOutlook } from '@wander/forecast';
import type { Tour } from '@wander/contracts';
import { useEffect, useRef, useState } from 'react';
import { formatInstant } from './ui/format.ts';
import { isAccountRoute, openAccountTour } from '../planning/client.ts';
import { applyVerdict, fetchStart } from '../forecast/overlay.ts';
import { rememberPlannedTrip } from '../tour/planned.ts';
import { prepareDownloadMap } from './map-download.ts';
import { isRunning, openTour, removeTour, saveBuiltTour, type LibraryRow } from './client.ts';
import { useStartNotice } from '../ui/Notifications.tsx';
import { useOfflineValue, useOnline } from './ui/useOffline.ts';

export const offlineMapHash = (id: string) => `#karte/${encodeURIComponent(id)}/offline`;

export function ActionIcon({ kind }: { kind: 'save' | 'download' | 'start' | 'update' | 'check' | 'map' }) {
  const paths = {
    save: 'M6 3.5h12v17l-6-4-6 4z',
    download: 'M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3',
    start: 'm4 10 16-6-6 16-2-8z',
    update: 'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-4m-2 8a8 8 0 0 0 14 4',
    map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
    check: 'm5 12 4 4L19 6',
  };
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]} /></svg>;
}

interface DownloadSnapshot { tour: Tour; seasonal?: SeasonalOutlook | undefined }

async function loadSnapshot(id: string): Promise<DownloadSnapshot> {
  const signal = AbortSignal.timeout(50_000);
  const { tour, trip } = await openAccountTour(id, signal);
  rememberPlannedTrip(id, trip);
  const post = async <T,>(path: string): Promise<T> => {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, signal, body: JSON.stringify({ tour }) });
    if (!response.ok) throw new Error('Tourbedingungen konnten nicht geladen werden.');
    return await response.json() as T;
  };
  const { tour: enriched } = await post<{ tour: Tour }>('/api/planning/enrich');
  const outsideForecast = Date.parse(tour.stages[0]!.departureAt) > Date.now() + FORECAST_HORIZON_DAYS * 86_400_000;
  const [forecast, seasonal] = await Promise.all([
    fetchStart(0, signal, enriched),
    outsideForecast ? post<SeasonalOutlook>('/api/forecast/seasonal').catch(() => undefined) : undefined,
  ]);
  return { tour: applyVerdict(enriched, forecast.verdict), seasonal };
}

async function installSnapshot(current: DownloadSnapshot) {
  const map = await prepareDownloadMap(current.tour);
  const result = await saveBuiltTour(current.tour, map, current.seasonal);
  if (result.status === 'failed') throw new Error(result.reason === 'quota' ? 'Zu wenig Speicherplatz für die Offline-Karte.' : 'Der Download wurde nicht abgeschlossen.');
}

/**
 * Online, a downloaded account tour older than the account's last change of
 * start time or stage is downloaded again, so the trail copy starts on time.
 */
export function useAccountCopyRefresh(tourId: string | undefined, online: boolean) {
  const startNotice = useStartNotice();
  useEffect(() => {
    if (!tourId || !online || !isAccountRoute(tourId)) return;
    let current = true;
    void (async () => {
      const row = await openTour(tourId);
      const installedAt = hasDownloadedMap(row) ? row?.entry.active?.installedAt : undefined;
      if (!installedAt) return;
      const { settings } = await openAccountTour(tourId, AbortSignal.timeout(15_000));
      if (!current || !settings.updatedAt || Date.parse(settings.updatedAt) <= Date.parse(installedAt) || isRunning(tourId)) return;
      const finish = startNotice(`Updating the offline copy (saved version from ${formatInstant(installedAt)}) …`);
      await loadSnapshot(tourId).then(installSnapshot).then(
        () => finish('Offline copy updated to the account version'),
        (error: unknown) => finish(`Offline copy not updated: ${error instanceof Error ? error.message : 'unknown error'}`, 'error'),
      );
    })().catch(() => undefined);
    return () => { current = false; };
  }, [tourId, online, startNotice]);
}

function hasDownloadedMap(row: LibraryRow | undefined) {
  return row?.health.state === 'complete' && row.entry.active?.manifest.assets.some(({ path }) => path === 'map.json');
}

export function DownloadedMapBadge({ tourId }: { tourId: string }) {
  const { value } = useOfflineValue(() => openTour(tourId), [tourId]);
  if (value?.entry.tourId !== tourId || !hasDownloadedMap(value)) return null;
  return <a className="badge download-badge" href={offlineMapHash(tourId)} title="Offline-Karte ansehen" data-testid="saved-offline">Heruntergeladen</a>;
}

/** Account saving is independent of the copy installed on this device. */
/**
 * `accountChangedAt`: when the start time or stage last changed in the account.
 * A downloaded copy older than that is refreshed as soon as the device is online.
 */
export function DownloadAction({ tourId, snapshot, ready = true, accountChangedAt }: {
  tourId: string; snapshot?: DownloadSnapshot; ready?: boolean; accountChangedAt?: string | null | undefined;
}) {
  const row = useOfflineValue(() => openTour(tourId), [tourId]);
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const startNotice = useStartNotice();
  const active = useRef(false);
  const downloaded = hasDownloadedMap(row.value);

  const change = async (action: 'download' | 'remove' | 'update') => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    const finish = startNotice(action === 'remove' ? 'Download wird entfernt …' : action === 'update' ? 'Download wird aktualisiert …' : 'Offline-Karte wird geladen …');
    try {
      if (action === 'remove') await removeTour(tourId);
      else {
        await installSnapshot(snapshot && (action !== 'update' || !isAccountRoute(tourId)) ? snapshot : await loadSnapshot(tourId));
      }
      row.reload();
      finish(action === 'remove' ? 'Download entfernt' : action === 'update' ? 'Download aktualisiert' : 'Download abgeschlossen');
      // field-companion: the same step readies the companion for this tour (model and offline voice, once per device)
      if (action !== 'remove') {
        const ready = startNotice('Begleiter wird offline bereit gemacht …');
        void import('../companion/ui/offline-ready.ts').then(({ prepareCompanionOffline }) => prepareCompanionOffline()).then(
          () => ready('Begleiter offline bereit'),
          (error: unknown) => ready(`Begleiter nicht offline bereit: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`, 'error'),
        );
      }
    } catch (error) {
      finish(error instanceof Error ? error.message : 'Offline-Aktion fehlgeschlagen.', 'error');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  const installedAt = downloaded ? row.value?.entry.active?.installedAt : undefined;
  const stale = Boolean(installedAt && accountChangedAt && isAccountRoute(tourId) && Date.parse(accountChangedAt) > Date.parse(installedAt));
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (!stale || !online || busy || !accountChangedAt || refreshed.current === accountChangedAt) return;
    refreshed.current = accountChangedAt;
    void change('update');
  });

  return (
    <div className="download-actions">
      {stale && installedAt && <p className="download-message" role="status" data-testid="offline-copy-stale">
        Offline copy: saved version from {formatInstant(installedAt)}. Changed in your account {formatInstant(accountChangedAt!)}{online ? ', updating …' : '; it updates when you are online.'}
      </p>}
      <div className="download-controls" aria-busy={busy}>
        <button className="download-icon" type="button" aria-label="Offline-Download" aria-pressed={Boolean(downloaded)}
          title={downloaded ? 'Download vom Gerät entfernen' : 'Offline herunterladen'}
          disabled={busy || row.loading || (!downloaded && (!online || !ready))}
          onClick={() => void change(downloaded ? 'remove' : 'download')}>
          <ActionIcon kind={downloaded ? 'check' : 'download'} />
        </button>
        {downloaded && <button className="download-icon" type="button" aria-label="Download aktualisieren" title="Download aktualisieren"
          disabled={busy || !online || !ready} onClick={() => void change('update')}><ActionIcon kind="update" /></button>}
      </div>
    </div>
  );
}

export function SaveTourButton({ saved, onSave }: { saved: boolean; onSave(): Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="tour-save">
      <button className="save-offline" type="button" disabled={saved || busy} onClick={async () => {
        setBusy(true);
        setError('');
        try { await onSave(); }
        catch (error) { setError(error instanceof Error ? error.message : 'Speichern fehlgeschlagen.'); }
        finally { setBusy(false); }
      }}><ActionIcon kind={saved ? 'check' : 'save'} /> {saved ? 'Gespeichert' : busy ? 'Speichert …' : 'Speichern'}</button>
      {error && <p className="download-message" role="alert">{error}</p>}
    </div>
  );
}
