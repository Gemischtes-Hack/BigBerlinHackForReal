import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  History,
  MAX_DAYS,
  completeIntent,
  MAX_GROUP,
  itineraryFromAlternative,
  overnightLine,
  type HikerProfile,
  type Intent,
  type IntentKey,
  type Itinerary,
  type RevisionAction,
  type TripOverrides,
} from '@wander/planning';
import { usePreferences } from '../ui/hooks.ts';
import { mapHash, rememberPlannedTour, rememberPlannedTrip } from '../tour/planned.ts';
import { SuppliesButton } from '../supplies/SuppliesDialog.tsx';
import { tripFromItinerary } from '../supplies/trip.ts';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import '../voice/voice.css';
import { requestPlan, requestReplan, requestRevision, requestTour, type PlanResult } from './client.ts';
import { dayColor, OvernightIcon } from './days.tsx';
import { PLANNING_SENTENCE_EVENT, type PlanningSentenceDetail } from './sentence.ts';
import './planning.css';

/** A request needs words; emoji or digits alone give the planner nothing to go on. */
const HAS_WORDS = /\p{L}{2}/u;
const WORDS_NEEDED = 'Beschreibe die Tour in Worten, z. B. „Tageswanderung ab Zermatt zum Schwarzsee“.';

// The map library is the largest part of the app; the form shows before it has loaded.
const PlanMap = lazy(() => import('./PlanMap.tsx').then((module) => ({ default: module.PlanMap })));

const STEPS: Record<string, string> = {
  intent: 'Wunsch verstehen',
  agent: 'KI plant',
  geocoding: 'Orte suchen',
  lodging: 'Unterkünfte suchen',
  routing: 'Wege im Wegenetz suchen',
  measuring: 'Etappen nachmessen',
  evidence: 'Quellen suchen',
  meal: 'Einkehr suchen',
};

const LABELS: Record<IntentKey, string> = {
  region: 'Region',
  date: 'Startdatum',
  days: 'Tage',
  groupSize: 'Personen',
  children: 'Mit Kindern',
  lengthKm: 'Länge pro Tag (km)',
  ascentM: 'Aufstieg pro Tag (hm)',
  loop: 'Rundtour',
  transport: 'Anreise',
  dog: 'Mit Hund',
  destinations: 'Ziele',
};

function FieldInput({ k, intent, onChange }: { k: IntentKey; intent: Intent; onChange: (next: Intent) => void }) {
  const field = intent[k];
  const id = `plan-field-${k}`;
  const set = (value: unknown) => onChange({ ...intent, [k]: { value, source: 'explicit' } } as Intent);
  let input;
  switch (k) {
    case 'loop':
    case 'dog':
    case 'children':
      input = <input id={id} type="checkbox" checked={intent[k].value} onChange={(e) => set(e.target.checked)} />;
      break;
    case 'transport':
      input = (
        <select id={id} value={intent.transport.value} onChange={(e) => set(e.target.value)}>
          <option value="egal">egal</option>
          <option value="oepnv">ÖPNV</option>
          <option value="auto">Auto</option>
        </select>
      );
      break;
    case 'lengthKm':
    case 'ascentM':
    case 'days':
    case 'groupSize':
      input = (
        <input
          id={id}
          type="number"
          min={k === 'days' || k === 'groupSize' ? 1 : 0}
          max={k === 'days' ? MAX_DAYS : k === 'groupSize' ? MAX_GROUP : undefined}
          value={intent[k].value}
          onChange={(e) => set(Number(e.target.value))}
        />
      );
      break;
    case 'destinations':
      input = (
        <input
          id={id}
          value={intent.destinations.value.join(', ')}
          onChange={(e) => set(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
        />
      );
      break;
    case 'date':
      input = <input id={id} type="date" value={intent.date.value} onChange={(e) => set(e.target.value)} />;
      break;
    default:
      input = <input id={id} value={intent.region.value} onChange={(e) => set(e.target.value)} />;
  }
  return (
    <div className="plan-field" data-source={field.source}>
      <label htmlFor={id}>
        {LABELS[k]} {field.source === 'angenommen' && <span className="plan-assumed">angenommen</span>}
      </label>
      {input}
    </div>
  );
}

/** A compact −/value/+ control; empty means "read from the sentence". */
function Stepper(props: { label: string; unit: (n: number) => string; value: number | undefined; resolved: number | undefined; min: number; max: number; onChange: (n: number | undefined) => void }) {
  const { label, unit, value, resolved, min, max, onChange } = props;
  const shown = value ?? resolved;
  const base = value ?? resolved ?? min;
  return (
    <div className="trip-field" role="group" aria-label={label} data-auto={value === undefined}>
      <span className="trip-label">{label}</span>
      <div className="trip-stepper">
        <button type="button" aria-label={`${label} weniger`} disabled={base <= min} onClick={() => onChange(Math.max(min, base - 1))}>
          −
        </button>
        <output aria-live="polite">{shown === undefined ? 'auto' : unit(shown)}</output>
        <button type="button" aria-label={`${label} mehr`} disabled={base >= max} onClick={() => onChange(Math.min(max, base + 1))}>
          +
        </button>
      </div>
      {value !== undefined ? (
        <button type="button" className="trip-reset" onClick={() => onChange(undefined)}>aus dem Satz</button>
      ) : (
        <span className="trip-hint">{resolved === undefined ? 'aus dem Satz' : 'erkannt'}</span>
      )}
    </div>
  );
}

function TripFields({ trip, onChange, resolved }: { trip: TripOverrides; onChange: (next: TripOverrides) => void; resolved: Intent | undefined }) {
  const set = <K extends keyof TripOverrides>(key: K, value: TripOverrides[K] | undefined) => {
    const next = { ...trip };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  };
  const children = trip.children ?? resolved?.children.value ?? false;
  return (
    <fieldset className="trip-fields">
      <legend className="visually-hidden">Eckdaten der Tour</legend>
      <Stepper label="Tage" unit={(n) => String(n)} value={trip.days} resolved={resolved?.days.value} min={1} max={MAX_DAYS} onChange={(n) => set('days', n)} />
      <Stepper label="Gruppe" unit={(n) => String(n)} value={trip.groupSize} resolved={resolved?.groupSize.value} min={1} max={MAX_GROUP} onChange={(n) => set('groupSize', n)} />
      <div className="trip-field" data-auto={trip.children === undefined}>
        <span className="trip-label" id="trip-kids-label">Kinder</span>
        <button type="button" role="switch" aria-checked={children} aria-labelledby="trip-kids-label" className="trip-switch" onClick={() => set('children', !children)}>
          <span>{children ? 'Ja' : 'Nein'}</span>
        </button>
        {trip.children !== undefined ? (
          <button type="button" className="trip-reset" onClick={() => set('children', undefined)}>aus dem Satz</button>
        ) : (
          <span className="trip-hint">{resolved ? 'erkannt' : 'aus dem Satz'}</span>
        )}
      </div>
      <div className="trip-field" data-auto={!trip.startDate}>
        <label className="trip-label" htmlFor="trip-start">Start</label>
        <input id="trip-start" type="date" value={trip.startDate ?? ''} placeholder={resolved?.date.value} onChange={(e) => set('startDate', e.target.value || undefined)} />
        {trip.startDate ? (
          <button type="button" className="trip-reset" onClick={() => set('startDate', undefined)}>aus dem Satz</button>
        ) : (
          <span className="trip-hint" title={resolved?.date.source === 'angenommen' ? 'angenommen' : undefined}>
            {resolved ? `${resolved.date.source === 'explicit' ? '' : '≈ '}${shortDate(resolved.date.value)}` : 'aus dem Satz'}
          </span>
        )}
      </div>
    </fieldset>
  );
}

const EXAMPLES = [
  '3 Tage Hüttentour im Stubaital zu viert',
  'Tageswanderung von Zermatt zum Schwarzsee',
  'Wochenende im Allgäu mit 2 Kindern, leichte Etappen',
  'Rundweg am Spitzingsee, 12 km, zum Soinsee',
];

const hours = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
const km = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
function shortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
}

/** Older plans (and the revisions) may only carry alternatives. */
function itinerariesOf(plan: PlanResult): Itinerary[] {
  if (plan.itineraries?.length) return plan.itineraries;
  return plan.alternatives.map((alt) => itineraryFromAlternative(alt, plan.intent, plan.start, plan.places));
}

function DayList({ itinerary, theme }: { itinerary: Itinerary; theme: 'light' | 'dark' }) {
  return (
    <ol className="plan-days" aria-label={`Tage von ${itinerary.label}`}>
      {itinerary.days.map((day, i) => (
        <li key={day.day} className="plan-day" style={{ '--day-color': dayColor(theme, i) } as React.CSSProperties}>
          <span className="plan-day-badge" aria-hidden="true">{day.day}</span>
          <div className="plan-day-body">
            <p className="plan-day-title">
              <span className="visually-hidden">Tag {day.day}: </span>
              {day.startName} → {day.endName}
              <span className="plan-day-date">{shortDate(day.date)}</span>
            </p>
            {day.stats ? (
              <p className="plan-day-metrics">
                <span>{km(day.stats.distanceKm)} km</span>
                <span>{day.stats.ascentM} hm ↑</span>
                <span>{day.stats.descentM} hm ↓</span>
                <span>{hours(day.stats.durationMin)}</span>
                <span>bis {day.stats.maxElevationM} m</span>
              </p>
            ) : (
              <p className="plan-day-failed" role="note">Nicht im Wegenetz messbar{day.routingError ? `: ${day.routingError}` : ''}</p>
            )}
            {itinerary.days.length > 1 && (
              <p className="plan-day-night" data-type={day.overnight.type}>
                <OvernightIcon type={day.overnight.type} />
                <span>{day.day === itinerary.days.length ? 'Ankunft, Ende der Tour' : overnightLine(day.overnight)}</span>
                {day.overnight.note && <span className="plan-day-note">{day.overnight.note}</span>}
              </p>
            )}
            {day.notes && <p className="plan-day-note">{day.notes}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export interface PlanningPanelProps {
  /** Initial or externally supplied sentence (e.g. a voice-input transcript). */
  sentence?: string;
  /** Plan as soon as `sentence` is set. */
  autoSubmit?: boolean;
  /** From the profile store, when there is one. */
  profile?: HikerProfile;
}

interface Step {
  step: string;
  detail?: string | undefined;
}

export function PlanningPanel({ sentence: external, autoSubmit = false, profile }: PlanningPanelProps) {
  const { theme } = usePreferences();
  const [sentence, setSentence] = useState(external ?? '');
  const [trip, setTrip] = useState<TripOverrides>({});
  const tripRef = useRef(trip);
  tripRef.current = trip;
  const history = useRef(new History());
  const [plan, setPlan] = useState<PlanResult>();
  const [draft, setDraft] = useState<Intent>();
  const [selected, setSelected] = useState('alt-1');
  const [busy, setBusy] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const progressRef = useRef<HTMLDivElement>(null);
  const planning = busy !== null;
  // Keep the progress in view, e.g. in the phone's bottom sheet.
  useEffect(() => {
    if (planning) progressRef.current?.scrollIntoView({ block: 'nearest' });
  }, [planning]);

  const run = useCallback(async (job: (signal: AbortSignal, progress: (s: string, d?: string) => void) => Promise<PlanResult>, fresh: boolean) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setBusy('Starte');
    setSteps([]);
    try {
      const received = await job(controller.signal, (step, detail) => {
        setBusy(detail ?? STEPS[step] ?? step);
        setSteps((list) => {
          const entry = { step, detail };
          const last = list[list.length - 1];
          if (last && last.step === step && last.detail === undefined) return [...list.slice(0, -1), entry];
          return [...list, entry].slice(-40);
        });
      });
      // Older API answers lack days/group fields; fill them as assumptions.
      const next: PlanResult = { ...received, intent: completeIntent(received.intent, new Date().toISOString().slice(0, 10)) };
      if (fresh) history.current.reset(next);
      else history.current.push(next);
      setPlan(next);
      setDraft(next.intent);
      setSelected(itinerariesOf(next)[0]?.id ?? 'alt-1');
    } catch (e) {
      // The previous revision stays on screen.
      setError(controller.signal.aborted ? 'Abgebrochen – vorherige Planung bleibt.' : `${(e as Error).message}`);
    } finally {
      if (abort.current === controller) setBusy(null);
    }
  }, []);

  // A run left behind when the screen closes would keep the planning services busy.
  useEffect(() => () => abort.current?.abort(), []);

  const submit = useCallback(
    (text: string) => {
      if (text.trim().length < 3) return;
      if (!HAS_WORDS.test(text)) {
        setError(WORDS_NEEDED);
        return;
      }
      void run((signal, p) => requestPlan(text, tripRef.current, profile, signal, p), true);
    },
    [run, profile],
  );

  useEffect(() => {
    if (external === undefined) return;
    setSentence(external);
    setInputKey((k) => k + 1);
    if (autoSubmit) submit(external);
  }, [external, autoSubmit, submit]);

  useEffect(() => {
    const onSentence = (event: Event) => {
      const { text, submit: go } = (event as CustomEvent<PlanningSentenceDetail>).detail;
      setSentence(text);
      setInputKey((k) => k + 1);
      if (go) submit(text);
    };
    window.addEventListener(PLANNING_SENTENCE_EVENT, onSentence);
    return () => window.removeEventListener(PLANNING_SENTENCE_EVENT, onSentence);
  }, [submit]);

  const pick = (text: string) => {
    setSentence(text);
    setInputKey((k) => k + 1);
    submit(text);
  };
  const openOnMap = async (itineraryId: string) => {
    if (!plan) return;
    setOpening(itineraryId);
    setError(null);
    try {
      const { tour, trip: meta } = await requestTour({ ...plan, itineraries: itinerariesOf(plan) }, itineraryId);
      rememberPlannedTour(tour);
      const chosen = itinerariesOf(plan).find((it) => it.id === itineraryId);
      rememberPlannedTrip(tour.id, { ...meta, overnights: chosen?.days.map((day) => day.overnight.type) ?? [], region: plan.intent.region.value });
      location.hash = mapHash(tour.id);
    } catch (e) {
      setError(`Tour konnte nicht erstellt werden: ${(e as Error).message}`);
    } finally {
      setOpening(null);
    }
  };
  const reviseWith = (action: RevisionAction) => plan && void run((s, p) => requestRevision(plan, action, s, p), false);
  const replan = () => plan && draft && void run((s, p) => requestReplan(plan, draft, s, p), false);
  const undo = () => {
    const prev = history.current.undo() as PlanResult | undefined;
    if (prev) {
      setPlan(prev);
      setDraft(prev.intent);
      setSelected(itinerariesOf(prev)[0]?.id ?? 'alt-1');
    }
  };

  const keys = Object.keys(LABELS) as IntentKey[];
  const assumed = draft ? keys.filter((k) => draft[k]?.source === 'angenommen').length : 0;
  const itineraries = plan ? itinerariesOf(plan) : [];
  const multiDay = itineraries.some((it) => it.days.length > 1);
  const planner = plan?.planner;

  return (
    <div className="plan-app">
      <Suspense fallback={<div className="plan-map" />}>
        <PlanMap plan={plan} itineraries={itineraries} selected={selected} theme={theme} />
      </Suspense>
      <section className="plan-panel" aria-label="Tour planen">
        <header className="plan-head">
          <h1>Tour planen</h1>
          <p>Beschreibe deine Wanderung, auch über mehrere Tage. Die KI sucht Wege, Hütten und Etappen; jede Etappe wird im echten Wegenetz nachgemessen.</p>
        </header>

        <VoiceInput key={inputKey} initialText={sentence} busy={busy !== null} onTranscript={(text) => { setSentence(text); submit(text); }} />

        {busy !== null && (
          <div className="plan-progress" role="status" ref={progressRef}>
            <div className="plan-progress-head">
              <span className="plan-spinner" aria-hidden="true" />
              <span>{busy} …</span>
              <button type="button" className="plan-link" onClick={() => abort.current?.abort()}>Abbrechen</button>
            </div>
            {steps.length > 1 && (
              <ol className="plan-steps" aria-label="Bisherige Schritte">
                {steps.slice(-6, -1).map((s, i) => (
                  <li key={`${i}-${s.step}-${s.detail ?? ''}`}>{s.detail ?? STEPS[s.step] ?? s.step}</li>
                ))}
              </ol>
            )}
          </div>
        )}
        {error && <p role="alert" className="plan-error">{error}</p>}
        <p className="plan-optional">Dein Tourwunsch genügt. Alle Angaben darunter sind optional.</p>
        <TripFields trip={trip} onChange={setTrip} resolved={plan?.intent} />

        {!plan && busy === null && (
          <div className="plan-examples">
            <p>Zum Beispiel</p>
            {EXAMPLES.map((text) => (
              <button key={text} type="button" onClick={() => pick(text)}>{text}</button>
            ))}
          </div>
        )}

        {plan && draft && (
          <>
            <div className="plan-section-head">
              <h2>{itineraries.length > 1 ? 'Varianten' : 'Plan'}</h2>
              {plan.summary && <span className="plan-summary">{plan.summary}</span>}
              {!plan.summary && (
                <span className="plan-summary">
                  {plan.intent.groupSize.value === 1 ? '1 Person' : `${plan.intent.groupSize.value} Personen`}
                  {plan.intent.children.value ? ' mit Kindern' : ''} · ab {shortDate(plan.intent.date.value)}
                </span>
              )}
            </div>
            <ul className="plan-alts" aria-label="Gemessene Varianten">
              {itineraries.map((it) => {
                const active = it.id === selected;
                return (
                  <li key={it.id} className="plan-alt" data-selected={active}>
                    <button type="button" className="plan-alt-select" aria-pressed={active} onClick={() => setSelected(it.id)}>
                      <span className="plan-alt-title">
                        {it.label}
                        {it.title && <span className="plan-alt-name"> · {it.title}</span>}
                      </span>
                      <span className="plan-metrics">
                        {it.days.length > 1 && <span><strong>{it.days.length}</strong> Tage</span>}
                        <span><strong>{km(it.totals.distanceKm)}</strong> km</span>
                        <span><strong>{it.totals.ascentM}</strong> hm ↑</span>
                        <span><strong>{it.totals.descentM}</strong> hm ↓</span>
                        <span><strong>{hours(it.totals.durationMin)}</strong>{it.days.length > 1 ? ' gesamt' : ''}</span>
                      </span>
                    </button>
                    {active && it.summary && <p className="plan-alt-summary">{it.summary}</p>}
                    {active && (it.days.length > 1 || it.days[0]?.stats === null) && <DayList itinerary={it} theme={theme} />}
                    {(it.matches.length > 0 || it.misses.length > 0) && (
                      <ul className="plan-explain">
                        {it.matches.map((m) => <li key={m} data-kind="match">{m}</li>)}
                        {it.misses.map((m) => <li key={m} data-kind="miss">{m}</li>)}
                      </ul>
                    )}
                    {active && (
                      <button
                        type="button"
                        className="plan-primary"
                        disabled={opening !== null || busy !== null || it.failedDays.length > 0}
                        onClick={() => void openOnMap(it.id)}
                      >
                        {opening === it.id ? 'Tour wird erstellt …' : it.failedDays.length > 0 ? `Tag ${it.failedDays.join(', ')} nicht messbar` : 'Auf der Karte prüfen'}
                      </button>
                    )}
                    {/* trip-supplies: gear and meals for this variant, before it becomes a tour. */}
                    {active && it.failedDays.length === 0 && (
                      <div className="plan-supplies">
                        <SuppliesButton routeId={plan.routeIds?.[it.id]} trip={tripFromItinerary(it, completeIntent(plan.intent, new Date().toISOString().slice(0, 10)))} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {plan.warnings?.length > 0 && (
              <ul className="plan-warnings" aria-label="Hinweise zur Tour">
                {plan.warnings.map((w) => (
                  <li key={w.title} data-severity={w.severity}>
                    <strong>{w.title}</strong>
                    {w.text && <span>{w.text}</span>}
                  </li>
                ))}
              </ul>
            )}

            {!multiDay && (
              <div className="plan-chips" role="group" aria-label="Route ändern">
                <button type="button" onClick={() => reviseWith('shorter')} disabled={busy !== null}>Kürzer</button>
                <button type="button" onClick={() => reviseWith('reverse')} disabled={busy !== null}>Richtung umkehren</button>
                <button type="button" onClick={() => reviseWith('meal')} disabled={busy !== null}>Mit Einkehr</button>
                <button type="button" onClick={undo} disabled={!history.current.canUndo || busy !== null}>Rückgängig</button>
              </div>
            )}

            {plan.notes.length > 0 && <ul className="plan-notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}

            {plan.assumptions?.length > 0 && (
              <details className="plan-details" open>
                <summary>Annahmen der Planung</summary>
                <ul className="plan-assumptions">{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </details>
            )}

            <details className="plan-details">
              <summary>
                Angaben prüfen{assumed > 0 && <span className="plan-badge">{assumed} angenommen</span>}
                {plan.intentSource === 'regeln' && <span className="plan-badge">ohne Gemini gelesen</span>}
              </summary>
              <fieldset className="plan-fields">
                <legend className="visually-hidden">Felder des Wanderwunschs</legend>
                {keys.filter((k) => draft[k] !== undefined).map((k) => (
                  <FieldInput key={k} k={k} intent={draft} onChange={setDraft} />
                ))}
                <button type="button" onClick={replan} disabled={busy !== null}>Mit diesen Angaben neu planen</button>
              </fieldset>
            </details>

            <details className="plan-details">
              <summary>Quellen</summary>
              {plan.evidence.status === 'unavailable' ? (
                <p>Quellensuche nicht verfügbar ({plan.evidence.reason}). Planung ohne Quellen.</p>
              ) : plan.evidence.sources.length === 0 ? (
                <p>Keine Quellen gesucht.</p>
              ) : (
                <ul className="plan-sources">
                  {plan.evidence.sources.map((s, i) => (
                    <li key={`${i}-${s.url}`}>
                      <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
                      <span>{s.place} · abgerufen {new Date(s.retrievedAt).toLocaleString('de-DE')} · {s.note}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>

            {planner && (
              <p className="plan-planner">
                {planner.kind === 'agent' ? `Geplant mit ${planner.model ?? 'Gemini'}` : 'Ohne KI geplant (Regeln)'} · {planner.geminiCalls} KI-Aufrufe · {planner.routerCalls} Routen
                berechnet · {Math.round(planner.durationMs / 1000)} s.{multiDay ? ' Unterkünfte aus OpenStreetMap; Öffnung und freie Plätze nicht geprüft.' : ''}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
