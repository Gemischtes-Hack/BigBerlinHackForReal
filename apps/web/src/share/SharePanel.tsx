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
    <section className="share-messages" aria-label="SMS an den Notfallkontakt" data-testid="share-messages">
      {messages.map((message) => (
        <article key={`${message.kind}-${message.at}`} className="share-sms" data-status={message.status}>
          <p className="share-meta">
            <span className={`share-tag share-tag--${message.status === 'failed' ? 'hazard' : message.status === 'sent' ? 'ok' : 'caution'}`}>
              {message.status === 'dry-run' ? 'Testmodus · nicht gesendet' : message.status === 'sent' ? 'gesendet' : 'nicht gesendet'}
            </span>{' '}
            {message.kind === 'start' ? 'Tourplan' : 'Angekommen'} an {message.to} · {message.segments} SMS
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
      setError(failure instanceof Error ? failure.message : 'Das hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  };

  if (!online) return <p className="share-note">Teilen und Melden brauchen eine Verbindung. Ruf deinen Kontakt sonst direkt an.</p>;
  if (share === undefined) return <p role="status" className="share-note"><LoadingIndicator /> Geteilter Plan wird geprüft …</p>;

  if (share) {
    const plan = share.plan;
    const near = (instant: string) => timeNear(instant, plan.plannedStartAt, plan.timeZone);
    return (
      <div className="share" data-testid="share-active">
        <p className={`share-status ${share.checkedInAt ? 'share-status--ok' : ''}`} role="status">
          {share.checkedInAt
            ? <><strong>Angekommen um {near(share.checkedInAt)}.</strong> Die Meldefrist entfällt.</>
            : <><strong>Geteilt. Meldung bis {near(plan.alarmAt)}.</strong> Ohne Meldung soll dein Kontakt {plan.emergency.map((entry) => entry.number).join(' oder ')} anrufen.</>}
        </p>
        {share.link ? (
          <div className="share-link">
            <QrCode value={share.link} label="QR-Code des geteilten Tourplans" />
            <div className="share-link-actions">
              <label className="share-label" htmlFor="share-link">Link zum Tourplan</label>
              <input id="share-link" className="share-input" readOnly value={share.link} onFocus={(event) => event.currentTarget.select()} data-testid="share-link" />
              <div className="share-row">
                <button type="button" className="segment share-button" onClick={() => void navigator.clipboard?.writeText(share.link!).then(() => setCopied(true)).catch(() => undefined)}>
                  {copied ? 'Kopiert' : 'Link kopieren'}
                </button>
                {'share' in navigator && (
                  <button type="button" className="segment share-button" onClick={() => void navigator.share({ title: `Tourplan: ${plan.title}`, url: share.link! }).catch(() => undefined)}>
                    Senden …
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="share-note">Der Link wurde auf einem anderen Gerät erstellt. „Neu teilen“ erzeugt einen neuen Link und beendet den alten.</p>
        )}
        <Messages messages={share.messages} />
        <div className="share-row">
          {!share.checkedInAt && (
            <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => void run(async () => setShare(await checkIn(tour.id)))}>
              Bin angekommen
            </button>
          )}
          <button type="button" className="segment share-button" disabled={busy} onClick={() => void run(async () => { await endShare(tour.id); setShare(null); })}>
            Teilen beenden
          </button>
        </div>
        <p className="share-meta">Gültig bis {dayAndTime(share.expiresAt, plan.timeZone)} · Der Link zeigt nur die Route, keine Kontodaten.</p>
        {error && <p role="alert" className="share-error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="share" data-testid="share-new">
      <p className="share-intro">Hinterlege Route und späteste Rückkehr bei einer Person, die nicht mitgeht. Kommt bis zur Meldefrist keine Nachricht, ruft sie den Notruf.</p>
      <dl className="share-facts">
        <dt>Start</dt><dd>{dayAndTime(preview.plannedStartAt, tz)}</dd>
        <dt>Späteste Ankunft</dt><dd>{timeNear(preview.latestArrivalAt, preview.plannedStartAt, tz)}</dd>
        <dt>Meldung bis</dt><dd data-testid="share-alarm">{timeNear(preview.alarmAt, preview.plannedStartAt, tz)}</dd>
      </dl>
      <div className="segmented segmented-full" role="group" aria-label="Meldefrist nach der geplanten Ankunft">
        {ALARM_CHOICES.map((minutes) => (
          <button key={minutes} type="button" className="segment" data-state={alarmAfterMin === minutes ? 'on' : 'off'} aria-pressed={alarmAfterMin === minutes} onClick={() => setAlarm(minutes)}>
            + {hours(minutes)}
          </button>
        ))}
      </div>
      {contact ? (
        <label className="share-check">
          <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.currentTarget.checked)} />
          <span>SMS an {contact.name} ({contact.phone}){smsMode === 'dry-run' ? ' · Testmodus, es wird nichts gesendet' : ''}</span>
        </label>
      ) : (
        <p className="share-note">Für eine SMS hinterlege einen <a href="#profil">Notfallkontakt im Profil</a>. Den Link kannst du auch selbst weitergeben.</p>
      )}
      <button type="button" className="save-offline share-primary" disabled={busy} onClick={() => void run(async () => setShare(await shareTour(tour, { alarmAfterMin, notify: Boolean(contact && notify) })))}>
        {busy ? 'Wird geteilt …' : 'Tourplan teilen'}
      </button>
      {error && <p role="alert" className="share-error">{error}</p>}
    </div>
  );
}

const SHARE_ICON = <path d="M15 5l4 4-4 4M19 9H9a4 4 0 00-4 4v6" />;

export function ShareButton({ tour, className = 'supplies-open' }: { tour: Tour; className?: string }) {
  return (
    <SuppliesDialog className={className} label="Teilen" heading="Tourplan teilen" icon={SHARE_ICON} description={`${tour.title} · Route und Rückkehrzeit für deinen Notfallkontakt`}>
      <SharePanel tour={tour} />
      <LateReturnAlert tourId={tour.id} />
    </SuppliesDialog>
  );
}
