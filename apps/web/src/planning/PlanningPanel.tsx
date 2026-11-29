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
const WORDS_NEEDED = 'Describe the tour in words, e.g. “Day hike from Zermatt to Schwarzsee”.';

// The map library is the largest part of the app; the form shows before it has loaded.
const PlanMap = lazy(() => import('./PlanMap.tsx').then((module) => ({ default: module.PlanMap })));

const STEPS: Record<string, string> = {
  intent: 'Reading request',
  agent: 'AI planning',
  geocoding: 'Finding places',
  lodging: 'Finding lodging',
  routing: 'Finding trails',
  measuring: 'Measuring stages',
  evidence: 'Finding sources',
  meal: 'Finding food stops',
};

const LABELS: Record<IntentKey, string> = {
  region: 'Region',
  date: 'Start date',
  days: 'Days',
  groupSize: 'People',
  children: 'With children',
  lengthKm: 'Length per day (km)',
  ascentM: 'Ascent per day (m)',
  loop: 'Loop',
  transport: 'Getting there',
  dog: 'With dog',
  destinations: 'Destinations',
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
          <option value="egal">any</option>
          <option value="oepnv">Public transport</option>
          <option value="auto">Car</option>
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
        {LABELS[k]} {field.source === 'angenommen' && <span className="plan-assumed">assumed</span>}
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
        <button type="button" aria-label={`${label} fewer`} disabled={base <= min} onClick={() => onChange(Math.max(min, base - 1))}>
          −
        </button>
        <output aria-live="polite">{shown === undefined ? 'auto' : unit(shown)}</output>
        <button type="button" aria-label={`${label} more`} disabled={base >= max} onClick={() => onChange(Math.min(max, base + 1))}>
          +
        </button>
      </div>
      {value !== undefined ? (
        <button type="button" className="trip-reset" onClick={() => onChange(undefined)}>from sentence</button>
      ) : (
        <span className="trip-hint">{resolved === undefined ? 'from sentence' : 'detected'}</span>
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
      <legend className="visually-hidden">Tour basics</legend>
      <Stepper label="Days" unit={(n) => String(n)} value={trip.days} resolved={resolved?.days.value} min={1} max={MAX_DAYS} onChange={(n) => set('days', n)} />
      <Stepper label="Group" unit={(n) => String(n)} value={trip.groupSize} resolved={resolved?.groupSize.value} min={1} max={MAX_GROUP} onChange={(n) => set('groupSize', n)} />
      <div className="trip-field" data-auto={trip.children === undefined}>
        <span className="trip-label" id="trip-kids-label">Children</span>
        <button type="button" role="switch" aria-checked={children} aria-labelledby="trip-kids-label" className="trip-switch" onClick={() => set('children', !children)}>
          <span>{children ? 'Yes' : 'No'}</span>
        </button>
        {trip.children !== undefined ? (
          <button type="button" className="trip-reset" onClick={() => set('children', undefined)}>from sentence</button>
        ) : (
          <span className="trip-hint">{resolved ? 'detected' : 'from sentence'}</span>
        )}
      </div>
      <div className="trip-field" data-auto={!trip.startDate}>
        <label className="trip-label" htmlFor="trip-start">Start</label>
        <input id="trip-start" type="date" value={trip.startDate ?? ''} placeholder={resolved?.date.value} onChange={(e) => set('startDate', e.target.value || undefined)} />
        {trip.startDate ? (
          <button type="button" className="trip-reset" onClick={() => set('startDate', undefined)}>from sentence</button>
        ) : (
          <span className="trip-hint" title={resolved?.date.source === 'angenommen' ? 'assumed' : undefined}>
            {resolved ? `${resolved.date.source === 'explicit' ? '' : '≈ '}${shortDate(resolved.date.value)}` : 'from sentence'}
          </span>
        )}
      </div>
    </fieldset>
  );
}

const EXAMPLES = [
  '3-day hut tour in the Stubai Valley, four of us',
  'Day hike from Zermatt to Schwarzsee',
  'Weekend in the Allgäu with 2 kids, easy stages',
  'Loop at Spitzingsee, 12 km, to Soinsee',
];

const hours = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
const km = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 1 });
function shortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Older plans (and the revisions) may only carry alternatives. */
function itinerariesOf(plan: PlanResult): Itinerary[] {
  if (plan.itineraries?.length) return plan.itineraries;
  return plan.alternatives.map((alt) => itineraryFromAlternative(alt, plan.intent, plan.start, plan.places));
}

function DayList({ itinerary, theme }: { itinerary: Itinerary; theme: 'light' | 'dark' }) {
  return (
    <ol className="plan-days" aria-label={`Days of ${itinerary.label}`}>
      {itinerary.days.map((day, i) => (
        <li key={day.day} className="plan-day" style={{ '--day-color': dayColor(theme, i) } as React.CSSProperties}>
          <span className="plan-day-badge" aria-hidden="true">{day.day}</span>
          <div className="plan-day-body">
            <p className="plan-day-title">
              <span className="visually-hidden">Day {day.day}: </span>
              {day.startName} → {day.endName}
              <span className="plan-day-date">{shortDate(day.date)}</span>
            </p>
            {day.stats ? (
              <p className="plan-day-metrics">
                <span>{km(day.stats.distanceKm)} km</span>
                <span>{day.stats.ascentM} m ↑</span>
                <span>{day.stats.descentM} m ↓</span>
                <span>{hours(day.stats.durationMin)}</span>
                <span>up to {day.stats.maxElevationM} m</span>
              </p>
            ) : (
              <p className="plan-day-failed" role="note">Not measurable on the trail network{day.routingError ? `: ${day.routingError}` : ''}</p>
            )}
            {itinerary.days.length > 1 && (
              <p className="plan-day-night" data-type={day.overnight.type}>
                <OvernightIcon type={day.overnight.type} />
                <span>{day.day === itinerary.days.length ? 'Arrival, end of tour' : overnightLine(day.overnight)}</span>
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

type PlanJob = (signal: AbortSignal, progress: (s: string, d?: string) => void) => Promise<PlanResult>;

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
  const lastJob = useRef<{ job: PlanJob; fresh: boolean } | null>(null);
  const [refineText, setRefineText] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const progressRef = useRef<HTMLDivElement>(null);
  const planning = busy !== null;
  // Keep the progress in view, e.g. in the phone's bottom sheet.
  useEffect(() => {
    if (planning) progressRef.current?.scrollIntoView({ block: 'nearest' });
  }, [planning]);

  const run = useCallback(async (job: PlanJob, fresh: boolean) => {
    lastJob.current = { job, fresh };
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setBusy('Starting');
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
      lastJob.current = null;
      if (fresh) history.current.reset(next);
      else history.current.push(next);
      setPlan(next);
      setDraft(next.intent);
      setSelected(itinerariesOf(next)[0]?.id ?? 'alt-1');
    } catch (e) {
      // The previous revision stays on screen.
      setError(controller.signal.aborted ? 'Cancelled – previous plan kept.' : `${(e as Error).message}`);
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
      setError(`Could not create tour: ${(e as Error).message}`);
    } finally {
      setOpening(null);
    }
  };
  const retry = () => {
    const last = lastJob.current;
    if (last) void run(last.job, last.fresh);
  };
  /** A follow-up request; the earlier one goes along so "shorter" or "with a hut" refines it, a new place replaces it. */
  const refine = (text: string) => {
    const next = text.trim();
    if (next.length < 3) return;
    const earlier = plan?.sentence?.trim();
    const combined = earlier ? `${next} (earlier request: ${earlier})` : next;
    setRefineText('');
    submit(combined.slice(0, 500));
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
      <section className="plan-panel" aria-label="Plan a tour">
        <header className="plan-head">
          <h1>Plan a tour</h1>
          <p>Describe your hike, even over several days. The AI finds trails, huts and stages; each stage is measured on the real trail network.</p>
        </header>

        <VoiceInput key={inputKey} initialText={sentence} busy={busy !== null} onTranscript={(text) => { setSentence(text); submit(text); }} />

        {busy !== null && (
          <div className="plan-progress" role="status" ref={progressRef}>
            <div className="plan-progress-head">
              <span className="plan-spinner" aria-hidden="true" />
              <span>{busy} …</span>
              <button type="button" className="plan-link" onClick={() => abort.current?.abort()}>Cancel</button>
            </div>
            {steps.length > 1 && (
              <ol className="plan-steps" aria-label="Steps so far">
                {steps.slice(-6, -1).map((s, i) => (
                  <li key={`${i}-${s.step}-${s.detail ?? ''}`}>{s.detail ?? STEPS[s.step] ?? s.step}</li>
                ))}
              </ol>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="plan-error">
            {error}
            {busy === null && lastJob.current && (
              <>
                {' '}
                <button type="button" className="plan-link" onClick={retry}>Try again</button>
              </>
            )}
          </p>
        )}
        <p className="plan-optional">Your tour idea is enough. Everything below is optional.</p>
        <TripFields trip={trip} onChange={setTrip} resolved={plan?.intent} />

        {!plan && busy === null && (
          <div className="plan-examples">
            <p>For example</p>
            {EXAMPLES.map((text) => (
              <button key={text} type="button" onClick={() => pick(text)}>{text}</button>
            ))}
          </div>
        )}

        {plan && draft && (
          <>
            <form
              className="plan-refine"
              onSubmit={(event) => {
                event.preventDefault();
                refine(refineText);
              }}
            >
              <label className="visually-hidden" htmlFor="plan-refine-input">Plan another route or refine this one</label>
              <input
                id="plan-refine-input"
                type="text"
                value={refineText}
                maxLength={300}
                placeholder="Plan another route or refine this one…"
                onChange={(event) => setRefineText(event.target.value)}
                disabled={busy !== null}
              />
              <button type="submit" className="voice-submit" disabled={busy !== null || refineText.trim().length < 3}>Plan</button>
            </form>
            <div className="plan-section-head">
              <h2>{itineraries.length > 1 ? 'Options' : 'Plan'}</h2>
              {plan.summary && <span className="plan-summary">{plan.summary}</span>}
              {!plan.summary && (
                <span className="plan-summary">
                  {plan.intent.groupSize.value === 1 ? '1 person' : `${plan.intent.groupSize.value} people`}
                  {plan.intent.children.value ? ' with children' : ''} · from {shortDate(plan.intent.date.value)}
                </span>
              )}
            </div>
            <ul className="plan-alts" aria-label="Measured options">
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
                        {it.days.length > 1 && <span><strong>{it.days.length}</strong> days</span>}
                        <span><strong>{km(it.totals.distanceKm)}</strong> km</span>
                        <span><strong>{it.totals.ascentM}</strong> m ↑</span>
                        <span><strong>{it.totals.descentM}</strong> m ↓</span>
                        <span><strong>{hours(it.totals.durationMin)}</strong>{it.days.length > 1 ? ' total' : ''}</span>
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
                        {opening === it.id ? 'Creating tour …' : it.failedDays.length > 0 ? `Day ${it.failedDays.join(', ')} not measurable` : 'Check on the map'}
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
              <ul className="plan-warnings" aria-label="Tour notes">
                {plan.warnings.map((w) => (
                  <li key={w.title} data-severity={w.severity}>
                    <strong>{w.title}</strong>
                    {w.text && <span>{w.text}</span>}
                  </li>
                ))}
              </ul>
            )}

            {!multiDay && (
              <div className="plan-chips" role="group" aria-label="Change route">
                <button type="button" onClick={() => reviseWith('shorter')} disabled={busy !== null}>Shorter</button>
                <button type="button" onClick={() => reviseWith('reverse')} disabled={busy !== null}>Reverse direction</button>
                <button type="button" onClick={() => reviseWith('meal')} disabled={busy !== null}>With food stop</button>
                <button type="button" onClick={undo} disabled={!history.current.canUndo || busy !== null}>Undo</button>
              </div>
            )}

            {plan.notes.length > 0 && <ul className="plan-notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}

            {plan.assumptions?.length > 0 && (
              <details className="plan-details" open>
                <summary>Planning assumptions</summary>
                <ul className="plan-assumptions">{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </details>
            )}

            <details className="plan-details">
              <summary>
                Check details{assumed > 0 && <span className="plan-badge">{assumed} assumed</span>}
                {plan.intentSource === 'regeln' && <span className="plan-badge">read without Gemini</span>}
              </summary>
              <fieldset className="plan-fields">
                <legend className="visually-hidden">Hike request fields</legend>
                {keys.filter((k) => draft[k] !== undefined).map((k) => (
                  <FieldInput key={k} k={k} intent={draft} onChange={setDraft} />
                ))}
                <button type="button" onClick={replan} disabled={busy !== null}>Replan with these details</button>
              </fieldset>
            </details>

            <details className="plan-details">
              <summary>Sources</summary>
              {plan.evidence.status === 'unavailable' ? (
                <p>Source search unavailable ({plan.evidence.reason}). Planned without sources.</p>
              ) : plan.evidence.sources.length === 0 ? (
                <p>No sources searched.</p>
              ) : (
                <ul className="plan-sources">
                  {plan.evidence.sources.map((s, i) => (
                    <li key={`${i}-${s.url}`}>
                      <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
                      <span>{s.place} · retrieved {new Date(s.retrievedAt).toLocaleString('en-GB', { hourCycle: 'h23' })} · {s.note}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>

            {planner && (
              <p className="plan-planner">
                {planner.kind === 'agent' ? `Planned with ${planner.model ?? 'Gemini'}` : 'Planned without AI (rules)'} · {planner.geminiCalls} AI calls · {planner.routerCalls} routes
                computed · {Math.round(planner.durationMs / 1000)} s.{multiDay ? ' Lodging from OpenStreetMap; opening and free beds not checked.' : ''}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
