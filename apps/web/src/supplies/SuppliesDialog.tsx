import type { TourSupplyResults, TripSummary } from '@wander/supplies';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { readPackJson } from '../offline/client.ts';
import { PACK_PATHS } from '../offline/pack-documents.ts';
import { openAccountTour } from '../planning/client.ts';
import { TripSupplies } from './TripSupplies.tsx';
import { tripFromTour } from './trip.ts';

const BAG_ICON = <path d="M8 7V5a4 4 0 018 0v2M5 7h14l-1 13H6z" />;

/** A native dialog traps focus and handles Escape from both entry points. Briefing reuses it with its own label and icon. */
export function SuppliesDialog({ className, description, children, label = 'Ausrüstung & Essen', heading = 'Ausrüstung & Verpflegung', icon = BAG_ICON }: {
  className: string; description: ReactNode; children: ReactNode; label?: string; heading?: string; icon?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {icon}
        </svg>
        <span>{label}</span>
      </button>
      <dialog ref={dialog} className="supplies-dialog" aria-labelledby={titleId} onClose={() => setOpen(false)} onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
        <div className="supplies-dialog-head">
          <div>
            <h2 id={titleId}>{heading}</h2>
            <p>{description}</p>
          </div>
          <button type="button" className="supplies-dialog-close" aria-label="Schließen" onClick={() => setOpen(false)}>
            ×
          </button>
        </div>
        <div className="supplies-dialog-body">{open ? children : null}</div>
      </dialog>
    </>
  );
}

export function SuppliesButton({ trip, routeId, className = 'supplies-open' }: { trip: TripSummary; routeId?: string | undefined; className?: string }) {
  const days = trip.days.length;
  return (
    <SuppliesDialog className={className} description={`${trip.title} · ${days} ${days === 1 ? 'Tag' : 'Tage'} · ${trip.groupSize} ${trip.groupSize === 1 ? 'Person' : 'Personen'}`}>
      <TripSupplies key={routeId ?? trip.title} trip={trip} routeId={routeId} />
    </SuppliesDialog>
  );
}

interface LocalSupplies {
  trip: TripSummary;
  results: TourSupplyResults;
}

function SavedTourSupplies({ routeId, online }: { routeId: string; online: boolean }) {
  const [state, setState] = useState<{ trip: TripSummary; snapshot?: TourSupplyResults } | 'empty' | 'error'>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const read = async () => {
      if (online) {
        try {
          const { tour, trip } = await openAccountTour(routeId, signal);
          return { trip: tripFromTour(tour, trip) };
        } catch {
          if (controller.signal.aborted) return undefined;
        }
      }
      const local = await readPackJson(routeId, PACK_PATHS.supplies).catch(() => undefined) as LocalSupplies | undefined;
      if (local?.results && local.trip) return { trip: local.trip, snapshot: local.results };
      return online ? 'error' : 'empty';
    };
    void read().then((result) => { if (!controller.signal.aborted) setState(result); });
    return () => controller.abort();
  }, [routeId, online]);

  if (state === 'error') return <p role="alert">Die Tour konnte nicht geladen werden.</p>;
  if (state === 'empty') return <p>Für diese Tour sind auf dem Gerät keine Ausrüstungs- oder Essenspläne gespeichert.</p>;
  if (!state) return <p role="status">Tour wird geladen …</p>;
  return <>
    {state.snapshot && <p className="sup-muted">Heruntergeladene Kopie · Änderungen sind mit Verbindung möglich.</p>}
    {state.snapshot
      ? <TripSupplies key="device" trip={state.trip} snapshot={state.snapshot} />
      : <TripSupplies key={routeId} trip={state.trip} routeId={routeId} />}
  </>;
}

export function SavedTourSuppliesButton({ routeId, title, online }: { routeId: string; title: string; online: boolean }) {
  return (
    <SuppliesDialog className="button" description={title}>
      <SavedTourSupplies key={`${routeId}-${online}`} routeId={routeId} online={online} />
    </SuppliesDialog>
  );
}
