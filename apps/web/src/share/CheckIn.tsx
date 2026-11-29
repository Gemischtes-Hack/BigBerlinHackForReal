import { timeNear } from '@wander/share';
import { useEffect, useState } from 'react';
import { isAccountRoute } from '../planning/client.ts';
import { SHARE_CHANGED, checkIn, loadShare, type ShareView } from './client.ts';
import './share.css';

/** In Unterwegs: the shared plan's deadline and „Bin angekommen“. */
export function CheckIn({ tourId, online }: { tourId: string | undefined; online: boolean }) {
  const [share, setShare] = useState<ShareView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!tourId || !online || !isAccountRoute(tourId)) { setShare(null); return; }
    let live = true;
    const read = () => void loadShare(tourId).then((view) => { if (live) setShare(view); }, () => undefined);
    read();
    window.addEventListener(SHARE_CHANGED, read);
    return () => { live = false; window.removeEventListener(SHARE_CHANGED, read); };
  }, [tourId, online]);
  if (!share || !tourId) return null;
  const plan = share.plan;
  const near = (instant: string) => timeNear(instant, plan.plannedStartAt, plan.timeZone);
  return (
    <section className="panel share-checkin" aria-label="Geteilter Tourplan" data-testid="checkin">
      {share.checkedInAt ? (
        <p><strong>Angekommen um {near(share.checkedInAt)}.</strong> Dein Kontakt sieht das im geteilten Plan.</p>
      ) : (
        <>
          <p><strong>Tourplan geteilt.</strong> Meldung bis {near(plan.alarmAt)}.</p>
          <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => {
            setBusy(true);
            setError('');
            void checkIn(tourId).then(setShare, (failure: Error) => setError(failure.message)).finally(() => setBusy(false));
          }}>Bin angekommen</button>
        </>
      )}
      {error && <p role="alert" className="share-error">{error}</p>}
    </section>
  );
}
