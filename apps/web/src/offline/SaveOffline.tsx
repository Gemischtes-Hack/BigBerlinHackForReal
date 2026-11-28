import type { Tour } from '@wander/contracts';
import { useEffect, useState } from 'react';
import { openTour, saveBuiltTour, subscribe } from './client.ts';

type State = { kind: 'checking' } | { kind: 'unsaved' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string };

/**
 * „Offline speichern“ for a planned tour on the map. Once the pack is on the
 * device it links to the saved copy, which opens without network.
 */
export function SaveOffline({ tour, ready }: { tour: Tour; ready: boolean }) {
  const [state, setState] = useState<State>({ kind: 'checking' });

  useEffect(() => {
    let live = true;
    const check = () =>
      void openTour(tour.id)
        .then((row) => live && setState((s) => (s.kind === 'saving' ? s : { kind: row?.entry.active ? 'saved' : 'unsaved' })))
        .catch(() => live && setState({ kind: 'unsaved' }));
    check();
    const stop = subscribe(check);
    return () => {
      live = false;
      stop();
    };
  }, [tour.id]);

  const save = async () => {
    setState({ kind: 'saving' });
    try {
      const result = await saveBuiltTour(tour);
      setState(result.status === 'failed' ? { kind: 'failed', message: 'Speichern fehlgeschlagen. Ist genug Speicher frei?' } : { kind: 'saved' });
    } catch (error) {
      setState({ kind: 'failed', message: `Speichern fehlgeschlagen (${error instanceof Error ? error.message : String(error)}).` });
    }
  };

  if (state.kind === 'saved') {
    return (
      <a className="save-offline save-offline--done" href={`#/tour/${encodeURIComponent(tour.id)}`} data-testid="saved-offline">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        Offline gespeichert
      </a>
    );
  }
  return (
    <span className="save-offline-wrap">
      <button
        type="button"
        className="save-offline"
        disabled={!ready || state.kind === 'saving' || state.kind === 'checking'}
        onClick={() => void save()}
        title={ready ? 'Tour mit Wetterstand auf diesem Gerät speichern' : 'Wetter wird noch geprüft'}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
        </svg>
        <span className="save-offline-label">{state.kind === 'saving' ? 'Speichert …' : 'Offline speichern'}</span>
        <span className="save-offline-short">{state.kind === 'saving' ? '…' : 'Offline'}</span>
      </button>
      {state.kind === 'failed' ? (
        <span className="save-offline-error" role="alert">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
