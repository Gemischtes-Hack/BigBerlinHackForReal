import { FORECAST_HORIZON_DAYS, type SeasonalOutlook } from '@wander/forecast';
import type { Tour } from '@wander/contracts';
import { useRef, useState } from 'react';
import { isAccountRoute, openAccountTour } from '../planning/client.ts';
import { applyVerdict, fetchStart } from '../forecast/overlay.ts';
import { rememberPlannedTrip } from '../tour/planned.ts';
import { prepareDownloadMap } from './map-download.ts';
import { openTour, removeTour, saveBuiltTour, type LibraryRow } from './client.ts';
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
    if (!response.ok) throw new Error('Tour conditions could not be loaded.');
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

function hasDownloadedMap(row: LibraryRow | undefined) {
  return row?.health.state === 'complete' && row.entry.active?.manifest.assets.some(({ path }) => path === 'map.json');
}

export function DownloadedMapBadge({ tourId }: { tourId: string }) {
  const { value } = useOfflineValue(() => openTour(tourId), [tourId]);
  if (value?.entry.tourId !== tourId || !hasDownloadedMap(value)) return null;
  return <a className="badge download-badge" href={offlineMapHash(tourId)} title="View offline map" data-testid="saved-offline">Downloaded</a>;
}

/** Account saving is independent of the copy installed on this device. */
export function DownloadAction({ tourId, snapshot, ready = true }: {
  tourId: string; snapshot?: DownloadSnapshot; ready?: boolean;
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
    const finish = startNotice(action === 'remove' ? 'Removing download …' : action === 'update' ? 'Updating download …' : 'Loading offline map …');
    try {
      if (action === 'remove') await removeTour(tourId);
      else {
        const current = snapshot && (action !== 'update' || !isAccountRoute(tourId)) ? snapshot : await loadSnapshot(tourId);
        const map = await prepareDownloadMap(current.tour);
        const result = await saveBuiltTour(current.tour, map, current.seasonal);
        if (result.status === 'failed') throw new Error(result.reason === 'quota' ? 'Not enough storage for the offline map.' : 'The download did not finish.');
      }
      row.reload();
      finish(action === 'remove' ? 'Download removed' : action === 'update' ? 'Download updated' : 'Download complete');
      // field-companion: the same step readies the companion for this tour (model and offline voice, once per device)
      if (action !== 'remove') {
        const ready = startNotice('Getting companion ready offline …');
        void import('../companion/ui/offline-ready.ts').then(({ prepareCompanionOffline }) => prepareCompanionOffline()).then(
          () => ready('Companion ready offline'),
          (error: unknown) => ready(`Companion not ready offline: ${error instanceof Error ? error.message : 'unknown error'}`, 'error'),
        );
      }
    } catch (error) {
      finish(error instanceof Error ? error.message : 'Offline action failed.', 'error');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="download-actions">
      <div className="download-controls" aria-busy={busy}>
        <button className="download-icon" type="button" aria-label="Offline download" aria-pressed={Boolean(downloaded)}
          title={downloaded ? 'Remove download from device' : 'Download for offline'}
          disabled={busy || row.loading || (!downloaded && (!online || !ready))}
          onClick={() => void change(downloaded ? 'remove' : 'download')}>
          <ActionIcon kind={downloaded ? 'check' : 'download'} />
        </button>
        {downloaded && <button className="download-icon" type="button" aria-label="Update download" title="Update download"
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
        catch (error) { setError(error instanceof Error ? error.message : 'Saving failed.'); }
        finally { setBusy(false); }
      }}><ActionIcon kind={saved ? 'check' : 'save'} /> {saved ? 'Saved' : busy ? 'Saving …' : 'Save'}</button>
      {error && <p className="download-message" role="alert">{error}</p>}
    </div>
  );
}
