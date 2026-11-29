import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { parseTour, toInstant } from '@wander/contracts';
import type { ProfileDocument } from '@wander/supplies';
import {
  arrivalMessage,
  maskPhone,
  sanitizeContact,
  shareExpiry,
  sharedPlan,
  smsSegments,
  startMessage,
  type EmergencyContact,
} from '@wander/share';
import { isRouteId, type TourStore } from '../persistence/tours.ts';
import { isLive, type ShareMessage, type ShareRecord, type ShareStore } from '../persistence/shares.ts';
import type { ProfileStore } from '../supplies/store.ts';
import type { SmsSender } from './sms.ts';
import { sharePage, unavailablePage } from './page.ts';

export interface ShareDeps {
  store: ShareStore;
  tours?: TourStore | undefined;
  profiles: ProfileStore;
  sms: SmsSender;
  now: () => number;
  /** Public origin for links, e.g. https://wander-beta.onrender.com; else taken from the request. */
  publicUrl?: string | undefined;
  /** SMS per account and hour, test mode included. */
  maxSmsPerHour?: number;
}

export { PUBLIC_SHARE_PATH } from './public.ts';

type WithContact = ProfileDocument & { emergencyContact?: EmergencyContact | null };
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function registerShareRoutes(app: FastifyInstance, deps: ShareDeps): void {
  const nowIso = () => toInstant(deps.now());
  const sent = new Map<string, number[]>();
  const maxSms = deps.maxSmsPerHour ?? 6;
  const unauthenticated = (reply: FastifyReply) => reply.code(401).send({ error: 'unauthenticated' });

  const contactOf = async (accountId: string) => ((await deps.profiles.get(accountId)) as WithContact).emergencyContact ?? null;
  const origin = (request: FastifyRequest) => {
    if (deps.publicUrl) return deps.publicUrl.replace(/\/$/, '');
    // The browser's Origin names the address the hiker uses, also behind the dev proxy.
    const named = request.headers.origin;
    if (typeof named === 'string' && /^https?:\/\/[^/\s]+$/.test(named)) return named;
    const proto = String(request.headers['x-forwarded-proto'] ?? request.protocol).split(',')[0]!.trim();
    return `${proto}://${request.headers['x-forwarded-host'] ?? request.headers.host}`;
  };

  /** Sends or, in test mode, only records a message; counts against the hourly limit. */
  async function message(accountId: string, contact: EmergencyContact, kind: ShareMessage['kind'], text: string): Promise<ShareMessage> {
    const at = deps.now();
    const recent = (sent.get(accountId) ?? []).filter((time) => at - time < 60 * 60_000);
    const base = { kind, to: maskPhone(contact.phone), text, segments: smsSegments(text), mode: deps.sms.mode, at: toInstant(at) };
    if (recent.length >= maxSms) return { ...base, status: 'failed', error: 'Zu viele SMS in der letzten Stunde.' };
    sent.set(accountId, [...recent, at]);
    const result = await deps.sms.send(contact.phone, text);
    return { ...base, status: result.status, ...(result.error ? { error: result.error } : {}) };
  }

  const view = (record: ShareRecord, link?: string) => ({
    plan: record.plan,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    checkedInAt: record.checkedInAt,
    messages: record.messages,
    smsMode: deps.sms.mode,
    ...(link ? { link } : {}),
  });

  // --- Emergency contact in the profile ------------------------------------------

  app.get('/profile/contact', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    const contact = await contactOf(request.account.id);
    return reply.header('cache-control', 'no-store').send({
      contact: contact && { name: contact.name, senderName: contact.senderName, phone: maskPhone(contact.phone), consentAt: contact.consent.at },
      smsMode: deps.sms.mode,
    });
  });

  app.put<{ Body: unknown }>('/profile/contact', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    const checked = sanitizeContact(request.body, nowIso());
    if (!checked.ok) return reply.code(400).send({ error: 'invalid_contact', message: checked.message });
    await deps.profiles.patch(request.account.id, { emergencyContact: checked.contact } as Partial<ProfileDocument>);
    const { contact } = checked;
    return reply.header('cache-control', 'no-store').send({ contact: { name: contact.name, senderName: contact.senderName, phone: maskPhone(contact.phone), consentAt: contact.consent.at } });
  });

  app.delete('/profile/contact', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    await deps.profiles.patch(request.account.id, { emergencyContact: null } as unknown as Partial<ProfileDocument>);
    return reply.code(204).send();
  });

  // --- Sharing a saved tour --------------------------------------------------------

  const ownedTour = async (request: FastifyRequest<{ Params: { id: string } }>) =>
    Boolean(request.account && deps.tours && isRouteId(request.params.id) && await deps.tours.get(request.account.id, request.params.id));

  app.post<{ Params: { id: string }; Body: { tour?: unknown; alarmAfterMin?: number; notify?: boolean } }>(
    '/tours/:id/share',
    { bodyLimit: 8 * 1024 * 1024 },
    async (request, reply) => {
      if (!request.account) return unauthenticated(reply);
      if (!await ownedTour(request)) return reply.code(404).send({ error: 'Tour nicht gefunden' });
      const parsed = parseTour(request.body?.tour);
      if ((parsed.outcome !== 'complete' && parsed.outcome !== 'partial') || parsed.tour.id !== request.params.id) {
        return reply.code(422).send({ error: 'Tour nicht lesbar' });
      }
      const contact = request.body?.notify ? await contactOf(request.account.id) : null;
      if (request.body?.notify && !contact) return reply.code(409).send({ error: 'no_contact', message: 'Im Profil ist kein Notfallkontakt gespeichert.' });
      const plan = sharedPlan(parsed.tour, { alarmAfterMin: Number(request.body?.alarmAfterMin) });
      const token = randomBytes(24).toString('base64url');
      const link = `${origin(request)}/api/share/${token}`;
      const record: ShareRecord = {
        tokenHash: hashToken(token),
        accountId: request.account.id,
        tourId: request.params.id,
        plan,
        createdAt: nowIso(),
        expiresAt: shareExpiry(plan, deps.now()),
        checkedInAt: null,
        revokedAt: null,
        messages: [],
      };
      if (contact) record.messages.push(await message(request.account.id, contact, 'start', startMessage(plan, { senderName: contact.senderName, link })));
      await deps.store.create(record);
      return reply.header('cache-control', 'no-store').send(view(record, link));
    },
  );

  app.get<{ Params: { id: string } }>('/tours/:id/share', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    if (!isRouteId(request.params.id)) return reply.code(404).send({ error: 'Kein geteilter Plan' });
    const record = await deps.store.active(request.account.id, request.params.id, nowIso());
    // No active share is a normal state, not an error.
    if (!record) return reply.code(204).header('cache-control', 'no-store').send();
    return reply.header('cache-control', 'no-store').send(view(record));
  });

  app.post<{ Params: { id: string } }>('/tours/:id/share/checkin', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    if (!isRouteId(request.params.id)) return reply.code(404).send({ error: 'Kein geteilter Plan' });
    const record = await deps.store.active(request.account.id, request.params.id, nowIso());
    if (!record) return reply.code(404).send({ error: 'Kein geteilter Plan' });
    if (record.checkedInAt) return reply.header('cache-control', 'no-store').send(view(record));
    record.checkedInAt = nowIso();
    const told = record.messages.some((entry) => entry.kind === 'start' && entry.status !== 'failed');
    const contact = told ? await contactOf(request.account.id) : null;
    if (contact) {
      record.messages.push(await message(request.account.id, contact, 'arrival', arrivalMessage(record.plan, { senderName: contact.senderName, arrivedAt: record.checkedInAt })));
    }
    await deps.store.update(record.tokenHash, { checkedInAt: record.checkedInAt, messages: record.messages });
    return reply.header('cache-control', 'no-store').send(view(record));
  });

  app.delete<{ Params: { id: string } }>('/tours/:id/share', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    if (!isRouteId(request.params.id)) return reply.code(404).send({ error: 'Kein geteilter Plan' });
    const record = await deps.store.active(request.account.id, request.params.id, nowIso());
    if (record) await deps.store.update(record.tokenHash, { revokedAt: nowIso() });
    return reply.code(204).send();
  });

  // --- The public, read-only plan ----------------------------------------------------

  app.get<{ Params: { token: string }; Querystring: { format?: string } }>('/share/:token', async (request, reply) => {
    reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex').header('referrer-policy', 'no-referrer');
    const token = request.params.token;
    const record = /^[A-Za-z0-9_-]{32}$/.test(token) ? await deps.store.byToken(hashToken(token)) : undefined;
    const json = request.query.format === 'json';
    if (!record || !isLive(record, nowIso())) {
      return json ? reply.code(410).send({ error: 'not_available' }) : reply.code(410).type('text/html; charset=utf-8').send(unavailablePage());
    }
    const shared = { plan: record.plan, checkedInAt: record.checkedInAt, expiresAt: record.expiresAt };
    if (json) return reply.send(shared);
    return reply.type('text/html; charset=utf-8').send(sharePage(shared, deps.now()));
  });
}
