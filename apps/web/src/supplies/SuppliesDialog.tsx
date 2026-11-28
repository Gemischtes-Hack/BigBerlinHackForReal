import type { TripSummary } from '@wander/supplies';
import { useEffect, useRef, useState } from 'react';
import { TripSupplies } from './TripSupplies.tsx';

/**
 * „Ausrüstung & Essen“: opens gear and meal planning for one trip in a modal
 * dialog, so planner and map keep their layout. Native <dialog> gives focus
 * trapping and Escape for free.
 */
export function SuppliesButton({ trip, routeId, className = 'supplies-open' }: { trip: TripSummary; routeId?: string | undefined; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const days = trip.days.length;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 7V5a4 4 0 018 0v2M5 7h14l-1 13H6z" />
        </svg>
        <span>Ausrüstung &amp; Essen</span>
      </button>
      <dialog ref={dialog} className="supplies-dialog" aria-labelledby="supplies-dialog-title" onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="supplies-dialog-head">
          <div>
            <h2 id="supplies-dialog-title">Ausrüstung &amp; Verpflegung</h2>
            <p>
              {trip.title} · {days} {days === 1 ? 'Tag' : 'Tage'} · {trip.groupSize} {trip.groupSize === 1 ? 'Person' : 'Personen'}
            </p>
          </div>
          <button type="button" className="supplies-dialog-close" aria-label="Schließen" onClick={() => setOpen(false)}>
            ×
          </button>
        </div>
        {open ? <TripSupplies key={routeId ?? trip.title} trip={trip} routeId={routeId} /> : null}
      </dialog>
    </>
  );
}
