import { CONSENT_TEXT } from '@wander/share';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { loadContact, removeContact, saveContact, type ContactView } from './client.ts';
import './share.css';

/** „Notfallkontakt“ in Profil & Gear: who gets the tour plan and the arrival, with consent. */
export function ContactCard() {
  const id = useId();
  const [contact, setContact] = useState<ContactView | null | undefined>();
  const [smsMode, setSmsMode] = useState<'dry-run' | 'live'>('dry-run');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', senderName: '', consent: false });
  const [status, setStatus] = useState('');

  useEffect(() => {
    void loadContact().then((result) => { setContact(result.contact); setSmsMode(result.smsMode); }, () => setContact(null));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setStatus('');
    try {
      const saved = await saveContact(form);
      setContact(saved.contact);
      setEditing(false);
      setForm({ name: '', phone: '', senderName: '', consent: false });
      setStatus('Gespeichert.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Speichern fehlgeschlagen.');
    }
  };

  if (contact === undefined) return <p className="sup-muted">Wird geladen …</p>;
  if (contact && !editing) {
    return (
      <div className="share-contact" data-testid="contact-saved">
        <p><strong>{contact.name}</strong> · {contact.phone}</p>
        <p className="sup-muted">Die SMS nennt dich „{contact.senderName}“. Zugestimmt am {new Date(contact.consentAt).toLocaleDateString('de-DE')}.{smsMode === 'dry-run' ? ' SMS laufen gerade im Testmodus und werden nicht gesendet.' : ''}</p>
        <div className="share-row">
          <button type="button" className="sup-button sup-button-quiet" onClick={() => setEditing(true)}>Ändern</button>
          <button type="button" className="sup-button sup-button-quiet" onClick={() => void removeContact().then(() => { setContact(null); setStatus('Kontakt entfernt.'); })}>Entfernen</button>
        </div>
        {status && <p className="sup-muted" aria-live="polite">{status}</p>}
      </div>
    );
  }
  const field = (key: 'name' | 'phone' | 'senderName', label: string, props: Record<string, string>) => (
    <div className="pro-field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.currentTarget.value })} {...props} />
    </div>
  );
  return (
    <form className="pro-form share-contact" onSubmit={(event) => void submit(event)} noValidate data-testid="contact-form">
      <div className="pro-grid">
        {field('name', 'Name des Kontakts', { type: 'text', autoComplete: 'off', placeholder: 'z. B. Anna Muster' })}
        {field('phone', 'Handynummer mit Ländervorwahl', { type: 'tel', inputMode: 'tel', autoComplete: 'off', placeholder: '+41 79 123 45 67' })}
        {field('senderName', 'Dein Name in der SMS', { type: 'text', autoComplete: 'given-name', placeholder: 'z. B. Lukas' })}
      </div>
      <label className="share-check">
        <input type="checkbox" checked={form.consent} onChange={(event) => setForm({ ...form, consent: event.currentTarget.checked })} />
        <span>{CONSENT_TEXT}</span>
      </label>
      <div className="pro-save">
        <span className="sup-muted" aria-live="polite">{status}</span>
        {contact && <button type="button" className="sup-button sup-button-quiet" onClick={() => setEditing(false)}>Abbrechen</button>}
        <button type="submit" className="sup-button" disabled={!form.consent}>Kontakt speichern</button>
      </div>
    </form>
  );
}
