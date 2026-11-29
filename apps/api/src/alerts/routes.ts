import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { toInstant } from '@wander/contracts';
import { maskPhone, toGsm7 } from '@wander/share';
import { isRouteId, type TourStore } from '../persistence/tours.ts';
import type { SmsSender } from '../share/sms.ts';
import type { AlertStore, ReturnAlert } from './store.ts';

export interface AlertDeps {
  store: AlertStore;
  tours?: TourStore | undefined;
  sms: SmsSender;
  now: () => number;
  /** Alerts set per account and hour. */
  maxPerHour?: number;
  /** Alerts waiting at the same time per account. */
  maxScheduled?: number;
  log?: (line: string) => void;
}

const MIN_LEAD_MS = 60_000;
const MAX_LEAD_MS = 48 * 60 * 60_000;
/** After an alert fired, the number stays this long so "I'm back" can send the all-clear. */
export const KEEP_NUMBER_MS = 12 * 60 * 60_000;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export type AlertInput =
  | { ok: true; dueAt: string; phone: string; name: string | null; senderName: string; timeZone: string }
  | { ok: false; message: string };

/** Validates the browser's input: an international number and a due time 1 min to 48 h ahead. */
export function parseAlertInput(raw: unknown, nowMs: number): AlertInput {
  const input = (raw ?? {}) as Record<string, unknown>;
  const typed = text(input['phone'], 30);
  if (!/^\+|^00/.test(typed)) return { ok: false, message: 'Enter the number with its country code, e.g. +41 79 123 45 67.' };
  const phone = typed.replace(/[\s()+\-/.]/g, '').replace(/^00/, '');
  if (!/^[1-9]\d{7,14}$/.test(phone)) return { ok: false, message: 'This phone number is not valid.' };
  const due = Date.parse(text(input['dueAt'], 40));
  if (!Number.isFinite(due)) return { ok: false, message: 'Choose the time you expect to be back.' };
  if (due < nowMs + MIN_LEAD_MS) return { ok: false, message: 'The time must be at least one minute from now.' };
  if (due > nowMs + MAX_LEAD_MS) return { ok: false, message: 'The time must be within the next 48 hours.' };
  let timeZone = text(input['timeZone'], 60) || 'Europe/Zurich';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    timeZone = 'Europe/Zurich';
  }
  return { ok: true, dueAt: toInstant(due), phone, name: text(input['name'], 60) || null, senderName: text(input['senderName'], 40) || 'A Wander hiker', timeZone };
}

const clock = (instant: string, timeZone: string) =>
  new Date(instant).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });

/** The text the contact gets when the hiker is late. Never says anyone is safe or in danger. */
export function lateMessage(alert: Pick<ReturnAlert, 'senderName' | 'tourTitle' | 'dueAt' | 'timeZone' | 'name'>): string {
  const hello = alert.name ? `Hi ${alert.name}, ` : '';
  return toGsm7(
    `Wander: ${hello}${alert.senderName} planned to be back from "${alert.tourTitle}" by ${clock(alert.dueAt, alert.timeZone)} and has not checked in yet. ` +
      'Please try to reach them. If you cannot and you are worried, call 112.',
  );
}

export function backMessage(alert: Pick<ReturnAlert, 'senderName' | 'tourTitle'>): string {
  return toGsm7(`Wander: ${alert.senderName} has checked in as back from "${alert.tourTitle}". No need to act on the earlier message.`);
}

/** What the browser sees: no number, no account. A claimed alert still reads as scheduled. */
export const alertView = (alert: ReturnAlert) => ({
  id: alert.id,
  tourId: alert.tourId,
  dueAt: alert.dueAt,
  contact: alert.contact,
  name: alert.name,
  status: alert.status === 'sending' ? 'scheduled' : alert.status,
  createdAt: alert.createdAt,
  firedAt: alert.firedAt,
  cancelledAt: alert.cancelledAt,
  ...(alert.error ? { error: alert.error } : {}),
});

/** One pass: sends every due alert once and forgets old numbers. Returns the alerts it handled. */
export async function runDueAlerts(deps: Pick<AlertDeps, 'store' | 'sms' | 'now' | 'log'>): Promise<ReturnAlert[]> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const now = toInstant(deps.now());
  await deps.store.purgeNumbers(toInstant(deps.now() - KEEP_NUMBER_MS));
  const due = await deps.store.claimDue(now);
  for (const alert of due) {
    if (!alert.phone) {
      await deps.store.update(alert.id, { status: 'failed', error: 'No number stored', firedAt: now });
      continue;
    }
    const result = await deps.sms.send(alert.phone, lateMessage(alert));
    const status = result.status === 'sent' ? 'sent' : result.status === 'dry-run' ? 'dry-run' : 'failed';
    log(`[alert] ${alert.id} for ${alert.contact}: ${status === 'dry-run' ? 'test mode, no SMS sent' : status}`);
    // a failed send keeps no number: nothing will retry it
    await deps.store.update(alert.id, { status, firedAt: now, ...(status === 'failed' ? { phone: null, error: result.error ?? 'SMS failed' } : {}) });
    alert.status = status;
  }
  return due;
}

/** A timer in the API process; Cloud Run's minimum instance keeps it alive. */
export function startAlertScheduler(deps: Pick<AlertDeps, 'store' | 'sms' | 'now' | 'log'>, intervalMs = 30_000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runDueAlerts(deps)
      .catch((error: unknown) => console.error('[alert] check failed:', error instanceof Error ? error.message : error))
      .finally(() => { running = false; });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

export function registerAlertRoutes(app: FastifyInstance, deps: AlertDeps): void {
  const maxPerHour = deps.maxPerHour ?? 6;
  const maxScheduled = deps.maxScheduled ?? 3;
  const created = new Map<string, number[]>();
  const unauthenticated = (reply: FastifyReply) => reply.code(401).send({ error: 'unauthenticated' });
  const send = (reply: FastifyReply, alert: ReturnAlert) => reply.header('cache-control', 'no-store').send({ alert: alertView(alert), smsMode: deps.sms.mode });

  const ownedTitle = async (accountId: string, id: string): Promise<string | undefined> => {
    if (!deps.tours || !isRouteId(id)) return undefined;
    return (await deps.tours.get(accountId, id))?.title;
  };

  app.get<{ Params: { id: string } }>('/tours/:id/alert', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    if (!isRouteId(request.params.id)) return reply.code(404).send({ error: 'not_found' });
    const alert = await deps.store.latest(request.account.id, request.params.id);
    if (!alert || alert.status === 'cancelled') return reply.code(204).header('cache-control', 'no-store').send();
    return send(reply, alert);
  });

  app.post<{ Params: { id: string }; Body: unknown }>('/tours/:id/alert', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    const accountId = request.account.id;
    const title = await ownedTitle(accountId, request.params.id);
    if (title === undefined) return reply.code(404).send({ error: 'not_found', message: 'Tour not found.' });
    const input = parseAlertInput(request.body, deps.now());
    if (!input.ok) return reply.code(400).send({ error: 'invalid_alert', message: input.message });
    const at = deps.now();
    const recent = (created.get(accountId) ?? []).filter((time) => at - time < 60 * 60_000);
    if (recent.length >= maxPerHour) return reply.code(429).send({ error: 'rate_limited', message: 'Too many alerts in the last hour.' });
    // a new alert replaces the waiting one of the same tour
    const previous = await deps.store.latest(accountId, request.params.id);
    if (previous?.status === 'scheduled') await deps.store.update(previous.id, { status: 'cancelled', cancelledAt: toInstant(at), phone: null });
    const waiting = (await deps.store.scheduled(accountId)).length;
    if (waiting >= maxScheduled) return reply.code(429).send({ error: 'rate_limited', message: `At most ${maxScheduled} alerts can wait at the same time.` });
    created.set(accountId, [...recent, at]);
    const alert: ReturnAlert = {
      id: randomUUID(),
      accountId,
      tourId: request.params.id,
      tourTitle: text(title, 80) || 'a tour',
      dueAt: input.dueAt,
      timeZone: input.timeZone,
      phone: input.phone,
      contact: maskPhone(input.phone),
      name: input.name,
      senderName: input.senderName,
      status: 'scheduled',
      createdAt: toInstant(at),
      firedAt: null,
      cancelledAt: null,
    };
    await deps.store.create(alert);
    return send(reply, alert);
  });

  // "I'm back": stops a waiting alert, or sends the all-clear after one fired; the number is deleted either way.
  app.post<{ Params: { id: string } }>('/tours/:id/alert/cancel', async (request, reply) => {
    if (!request.account) return unauthenticated(reply);
    if (!isRouteId(request.params.id)) return reply.code(404).send({ error: 'not_found' });
    const alert = await deps.store.latest(request.account.id, request.params.id);
    if (!alert) return reply.code(404).send({ error: 'not_found', message: 'No alert for this tour.' });
    const now = toInstant(deps.now());
    if (alert.status === 'scheduled' || alert.status === 'sending') {
      Object.assign(alert, { status: 'cancelled', cancelledAt: now, phone: null });
      await deps.store.update(alert.id, { status: 'cancelled', cancelledAt: now, phone: null });
    } else if ((alert.status === 'sent' || alert.status === 'dry-run') && alert.phone && !alert.cancelledAt) {
      await deps.sms.send(alert.phone, backMessage(alert));
      Object.assign(alert, { cancelledAt: now, phone: null });
      await deps.store.update(alert.id, { cancelledAt: now, phone: null });
    }
    return send(reply, alert);
  });
}
