import { themeCss } from '@wander/theme';
import { clockAt, dayAndTime, formatKm, timeNear, type SharedPlan } from '@wander/share';

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

const css = `${themeCss()}
* { box-sizing: border-box; }
body { margin: 0; padding: 16px; background: var(--color-land); color: var(--color-text-primary); font: var(--font-size-label)/1.5 var(--font-family); }
main { max-width: 640px; margin: 0 auto; display: grid; gap: var(--space-lg); }
.card { padding: var(--space-lg) var(--space-xl); border-radius: var(--radius-panel); background: var(--color-inspector); border: 1px solid color-mix(in srgb, var(--color-contour) 70%, transparent); }
h1 { margin: 0; font-size: var(--font-size-title); line-height: 1.2; }
h2 { margin: 0 0 var(--space-sm); font-size: var(--font-size-label); }
p, ul, ol, dl { margin: 0; }
.eyebrow { color: var(--color-text-secondary); font-size: var(--font-size-caption); text-transform: uppercase; letter-spacing: .06em; }
.status { border-left: 6px solid var(--color-route); }
.status--alarm { border-left-color: var(--color-hazard); }
.status--alarm strong { color: var(--color-hazard); }
.status--ok strong { color: var(--color-route); }
.facts { display: grid; grid-template-columns: max-content 1fr; gap: 4px var(--space-lg); }
.facts dt { color: var(--color-text-secondary); }
.facts dd { margin: 0; font-weight: var(--font-weight-medium); }
ol.stages { padding-left: 1.2em; display: grid; gap: var(--space-xs); }
.muted { color: var(--color-text-secondary); font-size: var(--font-size-body); }
.call { display: flex; flex-wrap: wrap; gap: var(--space-sm); margin-top: var(--space-md); }
.call a { display: inline-flex; align-items: center; min-height: var(--touch-target); padding: 0 var(--space-lg); border-radius: var(--radius-pill); background: var(--color-text-primary); color: var(--color-inspector); font-weight: var(--font-weight-bold); text-decoration: none; }
svg { width: 100%; height: auto; display: block; border-radius: var(--radius-tile); background: var(--color-land); }
a { color: var(--color-route); }
`;

function sketch(line: SharedPlan['line']): string {
  if (line.length < 2) return '';
  const lons = line.map(([lon]) => lon);
  const lats = line.map(([, lat]) => lat);
  const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
  const w = Math.max((Math.max(...lons) - Math.min(...lons)) * k, 1e-6);
  const h = Math.max(Math.max(...lats) - Math.min(...lats), 1e-6);
  const scale = 280 / Math.max(w, h);
  const width = Math.round(w * scale) + 40;
  const height = Math.round(h * scale) + 40;
  const xy = ([lon, lat]: [number, number]) => `${(20 + (lon - Math.min(...lons)) * k * scale).toFixed(1)},${(20 + (Math.max(...lats) - lat) * scale).toFixed(1)}`;
  const points = line.map((point) => xy(point as [number, number])).join(' ');
  const [sx, sy] = xy(line[0] as [number, number]).split(',');
  const [ex, ey] = xy(line.at(-1) as [number, number]).split(',');
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Skizze der Route"><polyline points="${points}" fill="none" stroke="var(--color-route)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${sx}" cy="${sy}" r="7" fill="var(--color-inspector)" stroke="var(--color-route)" stroke-width="4"/><circle cx="${ex}" cy="${ey}" r="7" fill="var(--color-route)"/></svg>`;
}

const coords = ([lon, lat]: [number, number] | number[]) => `${lat!.toFixed(5)}, ${lon!.toFixed(5)}`;
const osm = ([lon, lat]: [number, number] | number[]) => `https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lon}#map=14/${lat}/${lon}`;

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${escape(title)}</title><style>${css}</style></head><body><main>${body}</main></body></html>`;
}

export function sharePage(shared: { plan: SharedPlan; checkedInAt: string | null; expiresAt: string }, nowMs: number): string {
  const { plan } = shared;
  const tz = plan.timeZone;
  const near = (instant: string) => timeNear(instant, plan.plannedStartAt, tz);
  const numbers = plan.emergency.map((entry) => `${escape(entry.label)} ${entry.number}`).join(' oder ');
  const overdue = !shared.checkedInAt && nowMs >= Date.parse(plan.alarmAt);
  const status = shared.checkedInAt
    ? `<section class="card status status--ok" data-state="arrived"><p><strong>Angekommen um ${escape(near(shared.checkedInAt))}.</strong></p><p class="muted">Die Meldefrist entfällt.</p></section>`
    : overdue
      ? `<section class="card status status--alarm" role="alert" data-state="overdue"><p><strong>Keine Meldung bis ${escape(near(plan.alarmAt))}.</strong> Ruf ${numbers} an und nenne Route, Startzeit und die Koordinaten unten.</p><div class="call">${plan.emergency.map((entry) => `<a href="tel:${entry.number}">${entry.number} anrufen</a>`).join('')}</div></section>`
      : `<section class="card status" data-state="underway"><p><strong>Unterwegs. Meldung erwartet bis ${escape(near(plan.alarmAt))}.</strong></p><p class="muted">Kommt bis dahin keine Meldung: ${numbers} anrufen.</p></section>`;
  const stages = plan.stages.map((stage) =>
    `<li>${escape(stage.from)} → ${escape(stage.to)}: ${escape(formatKm(stage.distanceM))}, ${stage.ascentM} m Aufstieg, ${escape(near(stage.departureAt))} bis ${escape(clockAt(stage.arrivalAt, tz))}</li>`).join('');
  return layout(`Tourplan: ${plan.title}`, `
<header class="card"><p class="eyebrow">Geteilter Tourplan</p><h1>${escape(plan.title)}</h1>${plan.synthetic ? '<p class="muted">Erfundenes Beispiel, nicht zur Navigation.</p>' : ''}</header>
${status}
<section class="card"><dl class="facts">
<dt>Geplanter Start</dt><dd>${escape(dayAndTime(plan.plannedStartAt, tz))}</dd>
<dt>Späteste Ankunft</dt><dd>${escape(near(plan.latestArrivalAt))}</dd>
<dt>Meldung bis</dt><dd>${escape(near(plan.alarmAt))}</dd>
<dt>Strecke</dt><dd>${escape(formatKm(plan.distanceM))}, ${plan.ascentM} m Aufstieg</dd>
<dt>Notruf</dt><dd>${plan.emergency.map((entry) => `<a href="tel:${entry.number}">${entry.number}</a> ${escape(entry.label)}`).join(' · ')}</dd>
</dl></section>
<section class="card"><h2>Etappen</h2><ol class="stages">${stages}</ol></section>
<section class="card"><h2>Start und Ziel</h2>${sketch(plan.line)}
<p class="muted">Start ${escape(plan.start.name)} (${plan.start.elevationM} m): <a href="${osm(plan.start.position)}">${coords(plan.start.position)}</a><br>Ziel ${escape(plan.end.name)} (${plan.end.elevationM} m): <a href="${osm(plan.end.position)}">${coords(plan.end.position)}</a></p></section>
<p class="muted">Zeiten in ${escape(tz)}. Geteilt über Wander. Der Plan enthält nur die Route, keine Kontodaten. Link gültig bis ${escape(dayAndTime(shared.expiresAt, tz))}.</p>`);
}

export const unavailablePage = () => layout('Tourplan nicht verfügbar', `<section class="card"><h1>Dieser Tourplan ist nicht mehr verfügbar.</h1><p class="muted">Der Link ist abgelaufen oder wurde beendet. Frag bei der Person nach, die ihn geteilt hat.</p></section>`);
