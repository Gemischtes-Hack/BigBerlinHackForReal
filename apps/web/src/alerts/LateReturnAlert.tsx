import { useEffect, useState } from 'react';
import { useOnline } from '../offline/ui/useOffline.ts';
import { isAccountRoute } from '../planning/client.ts';
import { cancelAlert, defaultTime, dueInstant, isTomorrow, loadAlert, setAlert, type AlertView, type SmsMode } from './client.ts';
import './alerts.css';

const clock = (instant: string) => new Date(instant).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function StatusLine({ view }: { view: AlertView }) {
  const { alert } = view;
  const to = `${alert.name ? `${alert.name}, ` : ''}${alert.contact}`;
  switch (alert.status) {
    case 'scheduled':
      return <p className="alert-status" data-testid="alert-status" data-status="scheduled">Alert set for {clock(alert.dueAt)}{isTomorrow(alert.dueAt, Date.now()) ? ' tomorrow' : ''} · to {to}</p>;
    case 'sent':
      return <p className="alert-status" data-testid="alert-status" data-status="sent">Alert sent at {clock(alert.firedAt ?? alert.dueAt)} to {to}.</p>;
    case 'dry-run':
      return <p className="alert-status" data-testid="alert-status" data-status="dry-run">Test mode: no SMS sent. The alert would have gone to {to} at {clock(alert.firedAt ?? alert.dueAt)}.</p>;
    case 'cancelled':
      return <p className="alert-status" data-testid="alert-status" data-status="cancelled">You are back. The alert is off and the number is deleted.</p>;
    case 'failed':
      return <p className="alert-status alert-error" data-testid="alert-status" data-status="failed">The SMS could not be sent{alert.error ? `: ${alert.error}` : ''}.</p>;
  }
}

/** "If I'm not back by <time>, text <contact>": scheduled on the server, cancelled with "I'm back". */
export function LateReturnAlert({ tourId }: { tourId: string }) {
  const online = useOnline();
  const [view, setView] = useState<AlertView | null | undefined>();
  const [smsMode, setSmsMode] = useState<SmsMode>('dry-run');
  const [time, setTime] = useState(() => defaultTime(Date.now()));
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const usable = online && isAccountRoute(tourId);

  useEffect(() => {
    if (!usable) return;
    let live = true;
    const refresh = () => loadAlert(tourId).then((found) => {
      if (!live) return;
      setView(found ?? null);
      if (found) setSmsMode(found.smsMode);
    }, () => live && setView(null));
    void refresh();
    // the server fires the alert; while it is pending, look again now and then
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [tourId, usable]);

  if (!usable) return null;

  const run = async (task: () => Promise<AlertView>) => {
    setBusy(true);
    setError('');
    try {
      const next = await task();
      setView(next);
      setSmsMode(next.smsMode);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  const submit = () => {
    const dueAt = dueInstant(time, Date.now());
    if (!dueAt) return setError('Enter a time as HH:MM.');
    if (!/^\+?[0-9 ()-]{6,20}$/.test(phone.trim())) return setError('Enter the number in international form, e.g. +41 79 123 45 67.');
    void run(() => setAlert(tourId, { dueAt, phone: phone.trim(), ...(name.trim() ? { name: name.trim() } : {}) }));
  };
  const pending = view?.alert.status === 'scheduled';
  const preview = dueInstant(time, Date.now());

  return (
    <section className="late-alert" aria-label="Late-return alert" data-testid="late-alert">
      <header className="late-alert-head">
        <h3>Late-return alert</h3>
        <span className="late-alert-source">SMS via Vonage</span>
      </header>
      {view && <StatusLine view={view} />}
      {pending ? (
        <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => void run(() => cancelAlert(tourId))} data-testid="alert-back">
          {busy ? 'One moment …' : "I'm back"}
        </button>
      ) : (
        <form className="late-alert-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <label>
            <span>If I'm not back by</span>
            <input type="time" value={time} onChange={(event) => setTime(event.currentTarget.value)} required data-testid="alert-time" />
            {preview && isTomorrow(preview, Date.now()) && <small>tomorrow</small>}
          </label>
          <label>
            <span>text</span>
            <input type="tel" inputMode="tel" autoComplete="off" placeholder="+41 79 123 45 67" value={phone} onChange={(event) => setPhone(event.currentTarget.value)} required data-testid="alert-phone" />
          </label>
          <label>
            <span>Name (optional)</span>
            <input type="text" autoComplete="off" maxLength={40} value={name} onChange={(event) => setName(event.currentTarget.value)} data-testid="alert-name" />
          </label>
          <button type="submit" className="save-offline share-primary" disabled={busy} data-testid="alert-set">
            {busy ? 'Setting …' : 'Set alert'}
          </button>
        </form>
      )}
      <p className="late-alert-note">The number is stored only for this alert and deleted when it ends.</p>
      {smsMode === 'dry-run' && <p className="late-alert-note" data-testid="alert-test-mode">Test mode: no SMS sent · Vonage sends for real once live mode is switched on.</p>}
      {error && <p role="alert" className="share-error">{error}</p>}
    </section>
  );
}
