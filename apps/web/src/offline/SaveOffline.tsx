import type { SeasonalOutlook } from '@wander/forecast';
import { isAccountRoute, saveAccountTour } from '../planning/client.ts';
import { prepareDownloadMap, type DownloadMap } from './map-download.ts';
import type { Tour } from '@wander/contracts';
import { useEffect, useState } from 'react';
import { cancelDownload, openTour, saveBuiltTour, subscribe } from './client.ts';

type State = { kind: 'checking' } | { kind: 'unsaved' } | { kind: 'preparing' } | { kind: 'review'; map: DownloadMap } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string };

/**
 * „Offline speichern“ for a planned tour on the map. Once the pack is on the
 * device it links to the saved copy, which opens without network.
 */
export function SaveOffline({ tour, ready, seasonal }: { tour: Tour; ready: boolean; seasonal?: SeasonalOutlook | undefined }) {
  const [state, setState] = useState<State>({ kind: 'checking' });
  const [hasDownload, setHasDownload] = useState(false);

  useEffect(() => {
    let live = true;
    const check = () =>
      void openTour(tour.id)
        .then((row) => {
          if (!live) return;
          const ready = row?.health.state === 'complete';
          setHasDownload(ready);
          setState((current) => {
            if (current.kind === 'saving' || current.kind === 'preparing' || current.kind === 'review' || current.kind === 'failed') return current;
            return { kind: ready ? 'saved' : 'unsaved' };
          });
        })
        .catch(() => live && setState({ kind: 'unsaved' }));
    check();
    const stop = subscribe(check);
    return () => {
      live = false;
      stop();
    };
  }, [tour.id]);

  const save = async (map?: DownloadMap) => {
    if (isAccountRoute(tour.id) && !map) {
      setState({ kind: 'preparing' });
      try {
        setState({ kind: 'review', map: await prepareDownloadMap(tour) });
      } catch (error) {
        setState({ kind: 'failed', message: error instanceof Error ? error.message : 'Karte nicht verfügbar.' });
      }
      return;
    }
    setState({ kind: 'saving' });
    try {
      if (isAccountRoute(tour.id)) await saveAccountTour(tour.id);
      const result = await saveBuiltTour(tour, map, seasonal);
      setState(result.status === 'failed' ? { kind: 'failed', message: 'Speichern fehlgeschlagen. Ist genug Speicher frei?' } : { kind: 'saved' });
    } catch (error) {
      setState({ kind: 'failed', message: `Speichern fehlgeschlagen (${error instanceof Error ? error.message : String(error)}).` });
    }
  };

  if (state.kind === 'saved') {
    return (
      <span className="save-offline-wrap">
      <a className="save-offline save-offline--done" href={`#/tour/${encodeURIComponent(tour.id)}`} data-testid="saved-offline">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        Offline gespeichert
      </a>
      {isAccountRoute(tour.id) && <button type="button" className="save-offline" onClick={() => void save()} disabled={!ready}>Download aktualisieren</button>}
      </span>
    );
  }
  return (
    <span className="save-offline-wrap">
      <button
        type="button"
        className="save-offline"
        aria-label="Offline speichern"
        disabled={!ready || state.kind === 'saving' || state.kind === 'checking' || state.kind === 'preparing' || state.kind === 'review'}
        onClick={() => void save()}
        title={ready ? 'Tour mit Wetterstand auf diesem Gerät speichern' : 'Wetter wird noch geprüft'}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
        </svg>
        <span className="save-offline-label">{state.kind === 'saving' ? 'Lädt …' : state.kind === 'preparing' ? 'Karte wird vorbereitet …' : 'Offline speichern'}</span>
        <span className="save-offline-short">{state.kind === 'saving' ? '…' : 'Offline'}</span>
      </button>
      {state.kind === 'review' && <span className="save-offline-error" role="group" aria-label="Downloadgröße">
        Karte: {state.map.tiles.length} Kacheln, bis zu {Math.ceil(state.map.maxBytes / 1024 ** 2)} MB.
        <button type="button" className="save-offline" onClick={() => void save(state.map)}>Jetzt herunterladen</button>
        <button type="button" className="save-offline" onClick={() => setState({ kind: hasDownload ? 'saved' : 'unsaved' })}>Abbrechen</button>
      </span>}
      {state.kind === 'saving' && <button type="button" className="save-offline" onClick={() => cancelDownload(tour.id)}>Abbrechen</button>}
      {state.kind === 'failed' ? (
        <span className="save-offline-error" role="alert">
          {state.message}
          {hasDownload && <a className="save-offline save-offline--done" href={`#/tour/${encodeURIComponent(tour.id)}`}>Vorigen Download öffnen</a>}
        </span>
      ) : null}
    </span>
  );
}
