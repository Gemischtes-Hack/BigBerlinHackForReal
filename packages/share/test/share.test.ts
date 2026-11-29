import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import {
  CONSENT_TEXT,
  arrivalMessage,
  emergencyNumbers,
  maskPhone,
  sanitizeContact,
  shareExpiry,
  sharedPlan,
  smsSegments,
  startMessage,
  toGsm7,
} from '../src/index.ts';

const plan = sharedPlan(exampleTour);

test('the snapshot keeps route, times and deadline, and nothing about the account', () => {
  assert.equal(plan.title, 'Zermatt → Schwarzsee');
  assert.equal(plan.stages.length, 3);
  assert.equal(plan.plannedStartAt, '2026-10-10T06:00:00Z');
  assert.equal(plan.latestArrivalAt, '2026-10-10T10:40:16Z');
  assert.equal(plan.alarmAfterMin, 120);
  assert.equal(plan.alarmAt, '2026-10-10T12:40:16Z');
  assert.deepEqual(plan.emergency.map(({ number }) => number), ['112', '1414']);
  const [lon, lat] = exampleTour.stages[0]!.from.position;
  assert.deepEqual(plan.start.position, [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]);
  assert.equal(plan.end.name, exampleTour.stages[2]!.to.name);
  assert.ok(plan.line.length >= 2 && plan.line.length <= 200);
  const keys = JSON.stringify(Object.keys(plan));
  for (const forbidden of ['owner', 'email', 'phone', 'account', 'profile']) assert.ok(!keys.includes(forbidden));
  assert.equal(sharedPlan(exampleTour, { alarmAfterMin: 60 }).alarmAt, '2026-10-10T11:40:16Z');
  assert.equal(sharedPlan(exampleTour, { alarmAfterMin: 7 }).alarmAfterMin, 120, 'only the offered choices');
});

test('emergency numbers follow the tour zone', () => {
  assert.deepEqual(emergencyNumbers('Europe/Vienna').map(({ number }) => number), ['112', '140']);
  assert.deepEqual(emergencyNumbers('Europe/Berlin').map(({ number }) => number), ['112']);
});

test('the link lives a day past the deadline, within one hour and two weeks', () => {
  const at = Date.parse('2026-10-09T18:00:00Z');
  assert.equal(shareExpiry(plan, at), '2026-10-11T12:40:16.000Z');
  assert.equal(shareExpiry(plan, Date.parse('2026-10-20T00:00:00Z')), '2026-10-20T01:00:00.000Z');
  assert.equal(shareExpiry({ ...plan, alarmAt: '2027-06-01T00:00:00Z' }, at), new Date(at + 14 * 86_400_000).toISOString());
});

test('the start message carries route, times, deadline, numbers and link in GSM-7', () => {
  const text = startMessage(plan, { senderName: 'Lukas', link: 'https://wander.example/api/share/abc' });
  assert.equal(text,
    'Wander-Tourplan von Lukas: Zermatt - Schwarzsee, Zermatt - Schwarzsee, 3 Etappen, 6,8 km. Start Sa 10.10. 08:00, Ankunft spätestens 12:40. '
    + 'Ohne Meldung bis 14:40: Notruf 112 oder Rega 1414 anrufen. Plan: https://wander.example/api/share/abc');
  assert.equal(toGsm7(text), text);
  assert.equal(smsSegments(text), 2);
});

test('the arrival message is short and names the time', () => {
  const text = arrivalMessage(plan, { senderName: 'Lukas', arrivedAt: '2026-10-10T10:20:00Z' });
  assert.equal(text, 'Wander: Lukas ist angekommen (Zermatt - Schwarzsee, 12:20). Die Meldefrist entfällt.');
  assert.equal(smsSegments(text), 1);
  assert.match(arrivalMessage(plan, { senderName: 'Lukas', arrivedAt: '2026-10-11T07:00:00Z' }), /So 11\.10\. 09:00/);
});

test('GSM-7 keeps umlauts and replaces what would switch to Unicode', () => {
  assert.equal(toGsm7('Grüße → Hütte „Süd“ – 3°'), 'Grüße - Hütte "Süd" - 3 Grad');
  assert.equal(smsSegments('x'.repeat(160)), 1);
  assert.equal(smsSegments('x'.repeat(161)), 2);
  assert.equal(smsSegments('€'.repeat(81)), 2);
  assert.equal(maskPhone('41791234567'), '+41 ••• 567');
});

test('a contact needs a name, an international number and consent', () => {
  const now = '2026-11-29T05:00:00Z';
  const good = sanitizeContact({ name: ' Anna  Muster ', phone: '+41 79 123 45 67', senderName: 'Lukas', consent: true }, now);
  assert.deepEqual(good, { ok: true, contact: { name: 'Anna Muster', phone: '41791234567', senderName: 'Lukas', consent: { text: CONSENT_TEXT, at: now } } });
  assert.equal(sanitizeContact({ name: 'Anna', phone: '0041 79 123 45 67', senderName: 'L', consent: true }, now).ok, true);
  assert.match((sanitizeContact({ name: 'Anna', phone: '079 123 45 67', senderName: 'L', consent: true }, now) as { message: string }).message, /Ländervorwahl/);
  assert.match((sanitizeContact({ name: 'Anna', phone: '+41 79', senderName: 'L', consent: true }, now) as { message: string }).message, /nicht gültig/);
  assert.match((sanitizeContact({ name: 'Anna', phone: '+41791234567', senderName: 'L' }, now) as { message: string }).message, /Zustimmung/);
  assert.equal(sanitizeContact(null, now).ok, false);
});

test('a round trip is named as one', () => {
  const loop = { ...plan, end: { ...plan.end, name: plan.start.name } };
  assert.match(startMessage(loop, { senderName: 'Lukas', link: 'x' }), /: Zermatt - Schwarzsee, Rundtour ab Zermatt, 3 Etappen/);
});
