/** Shown next to the checkbox and stored with the contact, so it is clear what was agreed. */
export const CONSENT_TEXT =
  'I asked this person whether Wander may send them my tour plans and my arrival by SMS. The number stays in my profile and is only used when I share a tour plan.';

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
  if (!name) return { ok: false, message: 'Please enter the contact\'s name.' };
  if (!senderName) return { ok: false, message: 'Please enter the name the SMS should use for you.' };
  if (!/^\+|^00/.test(typed)) return { ok: false, message: 'Please enter the number with country code, e.g. +41 79 123 45 67.' };
  const phone = typed.replace(/[\s()+\-/.]/g, '').replace(/^00/, '');
  if (!/^[1-9]\d{7,14}$/.test(phone)) return { ok: false, message: 'This phone number is not valid.' };
  if (input['consent'] !== true) return { ok: false, message: 'Without consent, Wander does not save an emergency contact.' };
  return { ok: true, contact: { name, phone, senderName, consent: { text: CONSENT_TEXT, at: now } } };
}
