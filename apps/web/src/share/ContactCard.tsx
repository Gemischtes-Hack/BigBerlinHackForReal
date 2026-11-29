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
      setStatus('Saved.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Saving failed.');
    }
  };

  if (contact === undefined) return <p className="sup-muted">Loading …</p>;
  if (contact && !editing) {
    return (
      <div className="share-contact" data-testid="contact-saved">
        <p><strong>{contact.name}</strong> · {contact.phone}</p>
        <p className="sup-muted">The SMS calls you “{contact.senderName}”. Consent given on {new Date(contact.consentAt).toLocaleDateString('en-GB')}.{smsMode === 'dry-run' ? ' SMS is in test mode right now and nothing is sent.' : ''}</p>
        <div className="share-row">
          <button type="button" className="sup-button sup-button-quiet" onClick={() => setEditing(true)}>Edit</button>
          <button type="button" className="sup-button sup-button-quiet" onClick={() => void removeContact().then(() => { setContact(null); setStatus('Contact removed.'); })}>Remove</button>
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
        {field('name', 'Contact name', { type: 'text', autoComplete: 'off', placeholder: 'e.g. Anna Muster' })}
        {field('phone', 'Mobile number with country code', { type: 'tel', inputMode: 'tel', autoComplete: 'off', placeholder: '+41 79 123 45 67' })}
        {field('senderName', 'Your name in the SMS', { type: 'text', autoComplete: 'given-name', placeholder: 'e.g. Lukas' })}
      </div>
      <label className="share-check">
        <input type="checkbox" checked={form.consent} onChange={(event) => setForm({ ...form, consent: event.currentTarget.checked })} />
        <span>{CONSENT_TEXT}</span>
      </label>
      <div className="pro-save">
        <span className="sup-muted" aria-live="polite">{status}</span>
        {contact && <button type="button" className="sup-button sup-button-quiet" onClick={() => setEditing(false)}>Cancel</button>}
        <button type="submit" className="sup-button" disabled={!form.consent}>Save contact</button>
      </div>
    </form>
  );
}
