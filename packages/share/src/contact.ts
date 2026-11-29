/** Shown next to the checkbox and stored with the contact, so it is clear what was agreed. */
export const CONSENT_TEXT =
  'Ich habe diese Person gefragt, ob Wander ihr meine Tourpläne und meine Ankunft per SMS schicken darf. Die Nummer bleibt in meinem Profil und wird nur verwendet, wenn ich einen Tourplan teile.';

export interface EmergencyContact {
  name: string;
  /** International number, digits only, with country code (e.g. 41791234567). */
  phone: string;
  /** How the hiker is named in the message, e.g. "Lukas". */
  senderName: string;
  consent: { text: string; at: string };
}

export type ContactCheck = { ok: true; contact: EmergencyContact } | { ok: false; message: string };

/** Validates browser input; a contact is only kept with consent. */
export function sanitizeContact(raw: unknown, now: string): ContactCheck {
  const input = (raw ?? {}) as Record<string, unknown>;
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const name = text(input['name'], 60);
  const senderName = text(input['senderName'], 40);
  const typed = text(input['phone'], 30);
  if (!name) return { ok: false, message: 'Bitte gib den Namen des Kontakts an.' };
  if (!senderName) return { ok: false, message: 'Bitte gib an, mit welchem Namen die SMS dich nennt.' };
  if (!/^\+|^00/.test(typed)) return { ok: false, message: 'Bitte die Nummer mit Ländervorwahl eingeben, z. B. +41 79 123 45 67.' };
  const phone = typed.replace(/[\s()+\-/.]/g, '').replace(/^00/, '');
  if (!/^[1-9]\d{7,14}$/.test(phone)) return { ok: false, message: 'Diese Telefonnummer ist nicht gültig.' };
  if (input['consent'] !== true) return { ok: false, message: 'Ohne Zustimmung speichert Wander keinen Notfallkontakt.' };
  return { ok: true, contact: { name, phone, senderName, consent: { text: CONSENT_TEXT, at: now } } };
}
