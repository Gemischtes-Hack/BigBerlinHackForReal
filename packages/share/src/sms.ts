import { formatKm, timeNear, dayAndTime, type SharedPlan } from './plan.ts';

/** GSM 03.38 basic set: texts within it fit 160 characters per SMS instead of 70. */
const GSM7 = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
);
const GSM7_EXTENDED = new Set('^{}\\[~]|€');

const REPLACEMENTS: Record<string, string> = {
  '→': '-', '–': '-', '—': '-', '„': '"', '“': '"', '”': '"', '‚': "'", '‘': "'", '’': "'", '…': '...', '·': '-', '°': ' deg', ' ': ' ',
  á: 'a', â: 'a', ã: 'a', ç: 'c', ê: 'e', ë: 'e', í: 'i', î: 'i', ï: 'i', ó: 'o', ô: 'o', õ: 'o', ú: 'u', û: 'u', ÿ: 'y', œ: 'oe', Â: 'A', È: 'E', Ê: 'E', Î: 'I', Ô: 'O', Û: 'U',
};

/** Replaces characters outside GSM-7 so the message stays in the cheap encoding. */
export function toGsm7(text: string): string {
  return [...text].map((char) => (GSM7.has(char) || GSM7_EXTENDED.has(char) ? char : REPLACEMENTS[char] ?? '?')).join('');
}

/** Number of SMS a GSM-7 text needs (extended characters count twice). */
export function smsSegments(text: string): number {
  const units = [...text].reduce((sum, char) => sum + (GSM7_EXTENDED.has(char) ? 2 : 1), 0);
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

export const maskPhone = (digits: string): string => `+${digits.slice(0, 2)} ••• ${digits.slice(-3)}`;

function callLine(plan: SharedPlan): string {
  return plan.emergency.map((entry) => `${entry.label} ${entry.number}`).join(' or ');
}

/** First message to the contact: route, times, deadline, numbers and the link. */
export function startMessage(plan: SharedPlan, options: { senderName: string; link: string }): string {
  const tz = plan.timeZone;
  const stages = plan.stages.length === 1 ? '1 stage' : `${plan.stages.length} stages`;
  const route = plan.start.name === plan.end.name ? `Loop from ${plan.start.name}` : `${plan.start.name} - ${plan.end.name}`;
  const text = `Wander tour plan from ${options.senderName}: ${plan.title}, ${route}, ${stages}, ${formatKm(plan.distanceM)}. `
    + `Start ${dayAndTime(plan.plannedStartAt, tz)}, arrival by ${timeNear(plan.latestArrivalAt, plan.plannedStartAt, tz)} at the latest. `
    + `No word by ${timeNear(plan.alarmAt, plan.plannedStartAt, tz)}: call ${callLine(plan)}. Plan: ${options.link}`;
  return toGsm7(text);
}

/** Follow-up when the hiker checked in. */
export function arrivalMessage(plan: SharedPlan, options: { senderName: string; arrivedAt: string }): string {
  return toGsm7(`Wander: ${options.senderName} has arrived (${plan.title}, ${timeNear(options.arrivedAt, plan.plannedStartAt, plan.timeZone)}). No need to raise the alarm.`);
}
