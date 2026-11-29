import type { Tour } from '@wander/contracts';
import { ALARM_CHOICES, DEFAULT_ALARM_AFTER_MIN, dayAndTime, sharedPlan, timeNear } from '@wander/share';
import { useEffect, useMemo, useState } from 'react';
import { SuppliesDialog } from '../supplies/SuppliesDialog.tsx';
import { LoadingIndicator } from '../ui/Notifications.tsx';
import { useOnline } from '../offline/ui/useOffline.ts';
import { SHARE_CHANGED, checkIn, endShare, loadContact, loadShare, shareTour, type ContactView, type ShareMessageView, type ShareView } from './client.ts';
import { QrCode } from './QrCode.tsx';
import { LateReturnAlert } from '../alerts/LateReturnAlert.tsx';
import './share.css';

const hours = (minutes: number) => `${minutes / 60} h`;

function Messages({ messages }: { messages: ShareMessageView[] }) {
  if (messages.length === 0) return null;
  return (
    <section className="share-messages" aria-label="SMS to emergency contact" data-testid="share-messages">
      {messages.map((message) => (
        <article key={`${message.kind}-${message.at}`} className="share-sms" data-status={message.status}>
          <p className="share-meta">
            <span className={`share-tag share-tag--${message.status === 'failed' ? 'hazard' : message.status === 'sent' ? 'ok' : 'caution'}`}>
              {message.status === 'dry-run' ? 'Test mode · not sent' : message.status === 'sent' ? 'sent' : 'not sent'}
            </span>{' '}
            {message.kind === 'start' ? 'Tour plan' : 'Arrived'} to {message.to} · {message.segments} SMS
            {message.error ? ` · ${message.error}` : ''}
          </p>
          <p className="share-sms-text">{message.text}</p>
        </article>
      ))}
    </section>
  );
}

/** Route and return time for someone at home: link, QR, optional SMS and the check-in. */
export function SharePanel({ tour }: { tour: Tour }) {
  const online = useOnline();
  const [share, setShare] = useState<ShareView | null | undefined>();
  const [contact, setContact] = useState<ContactView | null>(null);
  const [smsMode, setSmsMode] = useState<'dry-run' | 'live'>('dry-run');
  const [alarmAfterMin, setAlarm] = useState<number>(DEFAULT_ALARM_AFTER_MIN);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const preview = useMemo(() => sharedPlan(tour, { alarmAfterMin }), [tour, alarmAfterMin]);
  const tz = tour.timeZone;

  useEffect(() => {
    if (!online) { setShare(null); return; }
    let live = true;
    void Promise.all([loadShare(tour.id).catch(() => null), loadContact().catch(() => ({ contact: null, smsMode: 'dry-run' as const }))])
      .then(([current, profile]) => {
        if (!live) return;
        setShare(current);
        setContact(profile.contact);
        setSmsMode(profile.smsMode);
      });
    return () => { live = false; };
  }, [tour.id, online]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      window.dispatchEvent(new Event(SHARE_CHANGED));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  if (!online) return <p className="share-note">Sharing and check-in need a connection. Otherwise call your contact directly.</p>;
  if (share === undefined) return <p role="status" className="share-note"><LoadingIndicator /> Checking shared plan …</p>;

  if (share) {
    const plan = share.plan;
    const near = (instant: string) => timeNear(instant, plan.plannedStartAt, plan.timeZone);
    return (
      <div className="share" data-testid="share-active">
        <p className={`share-status ${share.checkedInAt ? 'share-status--ok' : ''}`} role="status">
          {share.checkedInAt
            ? <><strong>Arrived at {near(share.checkedInAt)}.</strong> The check-in deadline is cleared.</>
            : <><strong>Shared. Check in by {near(plan.alarmAt)}.</strong> If you don't, your contact should call {plan.emergency.map((entry) => entry.number).join(' or ')}.</>}
        </p>
        {share.link ? (
          <div className="share-link">
            <QrCode value={share.link} label="QR code of the shared tour plan" />
            <div className="share-link-actions">
              <label className="share-label" htmlFor="share-link">Link to tour plan</label>
              <input id="share-link" className="share-input" readOnly value={share.link} onFocus={(event) => event.currentTarget.select()} data-testid="share-link" />
              <div className="share-row">
                <button type="button" className="segment share-button" onClick={() => void navigator.clipboard?.writeText(share.link!).then(() => setCopied(true)).catch(() => undefined)}>
                  {copied ? 'Copied' : 'Copy link'}
                </button>
                {'share' in navigator && (
                  <button type="button" className="segment share-button" onClick={() => void navigator.share({ title: `Tour plan: ${plan.title}`, url: share.link! }).catch(() => undefined)}>
                    Send …
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="share-note">The link was created on another device. Sharing again creates a new link and ends the old one.</p>
        )}
        <Messages messages={share.messages} />
        <div className="share-row">
          {!share.checkedInAt && (
            <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => void run(async () => setShare(await checkIn(tour.id)))}>
              I've arrived
            </button>
          )}
          <button type="button" className="segment share-button" disabled={busy} onClick={() => void run(async () => { await endShare(tour.id); setShare(null); })}>
            Stop sharing
          </button>
        </div>
        <p className="share-meta">Valid until {dayAndTime(share.expiresAt, plan.timeZone)} · The link shows only the route, no account data.</p>
        {error && <p role="alert" className="share-error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="share" data-testid="share-new">
      <p className="share-intro">Leave your route and latest return with someone who is not coming along. If you haven't checked in by the deadline, they call emergency services.</p>
      <dl className="share-facts">
        <dt>Start</dt><dd>{dayAndTime(preview.plannedStartAt, tz)}</dd>
        <dt>Latest arrival</dt><dd>{timeNear(preview.latestArrivalAt, preview.plannedStartAt, tz)}</dd>
        <dt>Check in by</dt><dd data-testid="share-alarm">{timeNear(preview.alarmAt, preview.plannedStartAt, tz)}</dd>
      </dl>
      <div className="segmented segmented-full" role="group" aria-label="Check-in deadline after planned arrival">
        {ALARM_CHOICES.map((minutes) => (
          <button key={minutes} type="button" className="segment" data-state={alarmAfterMin === minutes ? 'on' : 'off'} aria-pressed={alarmAfterMin === minutes} onClick={() => setAlarm(minutes)}>
            + {hours(minutes)}
          </button>
        ))}
      </div>
      {contact ? (
        <label className="share-check">
          <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.currentTarget.checked)} />
          <span>SMS to {contact.name} ({contact.phone}){smsMode === 'dry-run' ? ' · test mode, nothing is sent' : ''}</span>
        </label>
      ) : (
        <p className="share-note">For an SMS, add an <a href="#profil">emergency contact in your profile</a>. You can also pass on the link yourself.</p>
      )}
      <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => void run(async () => setShare(await shareTour(tour, { alarmAfterMin, notify: Boolean(contact && notify) })))}>
        {busy ? 'Sharing …' : 'Share tour plan'}
      </button>
      {error && <p role="alert" className="share-error">{error}</p>}
    </div>
  );
}

const SHARE_ICON = <path d="M15 5l4 4-4 4M19 9H9a4 4 0 00-4 4v6" />;

export function ShareButton({ tour, className = 'supplies-open' }: { tour: Tour; className?: string }) {
  return (
    <SuppliesDialog className={className} label="Share" heading="Share tour plan" icon={SHARE_ICON} description={`${tour.title} · Route and return time for your emergency contact`}>
      <SharePanel tour={tour} />
      <LateReturnAlert tourId={tour.id} />
    </SuppliesDialog>
  );
}
