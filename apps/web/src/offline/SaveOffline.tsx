import { FORECAST_HORIZON_DAYS, type SeasonalOutlook } from '@wander/forecast';
import type { Tour } from '@wander/contracts';
import { useRef, useState } from 'react';
import { isAccountRoute, openAccountTour } from '../planning/client.ts';
import { applyVerdict, fetchStart } from '../forecast/overlay.ts';
import { rememberPlannedTrip } from '../tour/planned.ts';
import { prepareDownloadMap } from './map-download.ts';
import { openTour, removeTour, saveBuiltTour } from './client.ts';
import { useOfflineValue, useOnline } from './ui/useOffline.ts';

export const offlineMapHash = (id: string) => `#karte/${encodeURIComponent(id)}/offline`;

export function ActionIcon({ kind }: { kind: 'save' | 'download' | 'start' | 'update' | 'check' }) {
  const paths = {
    save: 'M6 3.5h12v17l-6-4-6 4z',
    download: 'M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3',
    start: 'm4 10 16-6-6 16-2-8z',
    update: 'M20 7v5h-5M4 17v-5h5m-4 0a7 7 0 0 1 13-4l2 4M4 12l2 4a7 7 0 0 0 13-4',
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

/** Account saving is independent of the copy installed on this device. */
export function DownloadAction({ tourId, snapshot, ready = true, showBadge = false }: {
  tourId: string; snapshot?: DownloadSnapshot; ready?: boolean; showBadge?: boolean;
}) {
  const row = useOfflineValue(() => openTour(tourId), [tourId]);
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef(false);
  const downloaded = row.value?.health.state === 'complete' &&
    Boolean(row.value.entry.active?.manifest.assets.some(({ path }) => path === 'map.json'));

  const change = async (action: 'download' | 'remove' | 'update') => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setMessage(action === 'remove' ? 'Download wird entfernt …' : action === 'update' ? 'Download wird aktualisiert …' : 'Offline-Karte wird geladen …');
    try {
      if (action === 'remove') await removeTour(tourId);
      else {
        const current = snapshot && (action !== 'update' || !isAccountRoute(tourId)) ? snapshot : await loadSnapshot(tourId);
        const map = await prepareDownloadMap(current.tour);
        const result = await saveBuiltTour(current.tour, map, current.seasonal);
        if (result.status === 'failed') throw new Error(result.reason === 'quota' ? 'Zu wenig Speicherplatz für die Offline-Karte.' : 'Der Download wurde nicht abgeschlossen.');
      }
      row.reload();
      setMessage(action === 'remove' ? 'Download entfernt' : action === 'update' ? 'Download aktualisiert' : 'Heruntergeladen');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Offline-Aktion fehlgeschlagen.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="download-actions">
      <div className="download-controls" aria-busy={busy}>
        <button className="download-icon" type="button" aria-label="Offline-Download" aria-pressed={Boolean(downloaded)}
          title={downloaded ? 'Download vom Gerät entfernen' : 'Offline herunterladen'}
          disabled={busy || row.loading || (!downloaded && (!online || !ready))}
          onClick={() => void change(downloaded ? 'remove' : 'download')}>
          <ActionIcon kind={downloaded ? 'check' : 'download'} />
        </button>
        {downloaded && <button className="download-icon" type="button" aria-label="Download aktualisieren" title="Download aktualisieren"
          disabled={busy || !online || !ready} onClick={() => void change('update')}><ActionIcon kind="update" /></button>}
        {downloaded && showBadge && <a className="download-badge" href={offlineMapHash(tourId)} data-testid="saved-offline">Heruntergeladen</a>}
      </div>
      <p className={message ? 'download-message' : 'visually-hidden'} role="status">{message}</p>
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
