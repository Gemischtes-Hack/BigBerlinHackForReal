import { useCallback, useEffect, useRef, useState } from 'react';
import { History, type Intent, type IntentKey, type RevisionAction } from '@wander/planning';
import { usePreferences } from '../ui/hooks.ts';
import { mapHash, rememberPlannedTour } from '../tour/planned.ts';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import '../voice/voice.css';
import { requestPlan, requestReplan, requestRevision, requestTour, type PlanResult } from './client.ts';
import { PlanMap } from './PlanMap.tsx';
import { PLANNING_SENTENCE_EVENT, type PlanningSentenceDetail } from './sentence.ts';
import './planning.css';

const STEPS: Record<string, string> = {
  intent: 'Wunsch verstehen',
  geocoding: 'Orte suchen',
  routing: 'Wege im Wegenetz suchen',
  measuring: 'Varianten messen',
  evidence: 'Quellen suchen',
  meal: 'Einkehr suchen',
};

const LABELS: Record<IntentKey, string> = {
  region: 'Region',
  date: 'Datum',
  lengthKm: 'Länge (km)',
  ascentM: 'Aufstieg (hm)',
  loop: 'Rundweg',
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
      input = <input id={id} type="number" min={0} value={intent[k].value} onChange={(e) => set(Number(e.target.value))} />;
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

const EXAMPLES = [
  'Tageswanderung von Zermatt zum Schwarzsee',
  'Rundweg am Spitzingsee, 12 km, zum Soinsee',
  'Leichte Runde am Tegernsee mit Hund, 8 km',
];

const hours = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;

export interface PlanningPanelProps {
  /** Initial or externally supplied sentence (e.g. a voice-input transcript). */
  sentence?: string;
  /** Plan as soon as `sentence` is set. */
  autoSubmit?: boolean;
}

export function PlanningPanel({ sentence: external, autoSubmit = false }: PlanningPanelProps) {
  const { theme } = usePreferences();
  const [sentence, setSentence] = useState(external ?? '');
  const history = useRef(new History());
  const [plan, setPlan] = useState<PlanResult>();
  const [draft, setDraft] = useState<Intent>();
  const [selected, setSelected] = useState('alt-1');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);

  const run = useCallback(async (job: (signal: AbortSignal, progress: (s: string) => void) => Promise<PlanResult>, fresh: boolean) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setBusy('Starte');
    try {
      const next = await job(controller.signal, (step) => setBusy(STEPS[step] ?? step));
      if (fresh) history.current.reset(next);
      else history.current.push(next);
      setPlan(next);
      setDraft(next.intent);
      setSelected(next.alternatives[0]?.id ?? 'alt-1');
    } catch (e) {
      // The previous revision stays on screen.
      setError(controller.signal.aborted ? 'Abgebrochen – vorherige Route bleibt.' : `${(e as Error).message}`);
    } finally {
      if (abort.current === controller) setBusy(null);
    }
  }, []);

  const submit = useCallback(
    (text: string) => {
      if (text.trim().length < 3) return;
      void run((signal, p) => requestPlan(text, signal, p), true);
    },
    [run],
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
  const openOnMap = async (alternativeId: string) => {
    if (!plan) return;
    setOpening(alternativeId);
    setError(null);
    try {
      const tour = await requestTour(plan, alternativeId);
      rememberPlannedTour(tour);
      location.hash = mapHash(tour.id);
    } catch (e) {
      setError(`Tour konnte nicht erstellt werden: ${(e as Error).message}`);
    } finally {
      setOpening(null);
    }
  };
  const reviseWith = (action: RevisionAction) => plan && void run((s, p) => requestRevision(plan, action, s, p), false);
  const replan = () => plan && draft && void run((s, p) => requestReplan(draft, plan.revision, s, p), false);
  const undo = () => {
    const prev = history.current.undo();
    if (prev) {
      setPlan(prev as PlanResult);
      setDraft(prev.intent);
      setSelected(prev.alternatives[0]?.id ?? 'alt-1');
    }
  };

  const assumed = draft ? (Object.keys(LABELS) as IntentKey[]).filter((k) => draft[k].source === 'angenommen').length : 0;

  return (
    <div className="plan-app">
      <PlanMap plan={plan} selected={selected} theme={theme} />
      <section className="plan-panel" aria-label="Route planen">
        <header className="plan-head">
          <h1>Tour planen</h1>
          <p>Beschreibe deine Wanderung. Wir suchen passende Wege im echten Wegenetz und messen jede Variante.</p>
        </header>

        <VoiceInput key={inputKey} initialText={sentence} busy={busy !== null} onTranscript={(text) => { setSentence(text); submit(text); }} />

        {busy !== null && (
          <div className="plan-progress" role="status">
            <span className="plan-spinner" aria-hidden="true" />
            <span>{busy} …</span>
            <button type="button" className="plan-link" onClick={() => abort.current?.abort()}>Abbrechen</button>
          </div>
        )}
        {error && <p role="alert" className="plan-error">{error}</p>}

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
              <h2>Varianten</h2>
              {plan.summary && <span className="plan-summary">{plan.summary}</span>}
            </div>
            <ul className="plan-alts" aria-label="Gemessene Varianten">
              {plan.alternatives.map((alt) => {
                const active = alt.id === selected;
                return (
                  <li key={alt.id} className="plan-alt" data-selected={active}>
                    <button type="button" className="plan-alt-select" aria-pressed={active} onClick={() => setSelected(alt.id)}>
                      <span className="plan-alt-title">{alt.label}</span>
                      <span className="plan-metrics">
                        <span><strong>{alt.measures.distanceKm.toLocaleString('de-DE')}</strong> km</span>
                        <span><strong>{alt.measures.ascentM}</strong> hm ↑</span>
                        <span><strong>{alt.measures.descentM}</strong> hm ↓</span>
                        <span><strong>{hours(alt.measures.durationMin)}</strong></span>
                      </span>
                    </button>
                    {(alt.matches.length > 0 || alt.misses.length > 0) && (
                      <ul className="plan-explain">
                        {alt.matches.map((m) => <li key={m} data-kind="match">{m}</li>)}
                        {alt.misses.map((m) => <li key={m} data-kind="miss">{m}</li>)}
                      </ul>
                    )}
                    {active && (
                      <button type="button" className="plan-primary" disabled={opening !== null || busy !== null} onClick={() => void openOnMap(alt.id)}>
                        {opening === alt.id ? 'Tour wird erstellt …' : 'Auf der Karte prüfen'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="plan-chips" role="group" aria-label="Route ändern">
              <button type="button" onClick={() => reviseWith('shorter')} disabled={busy !== null}>Kürzer</button>
              <button type="button" onClick={() => reviseWith('reverse')} disabled={busy !== null}>Richtung umkehren</button>
              <button type="button" onClick={() => reviseWith('meal')} disabled={busy !== null}>Mit Einkehr</button>
              <button type="button" onClick={undo} disabled={!history.current.canUndo || busy !== null}>Rückgängig</button>
            </div>

            {plan.notes.length > 0 && <ul className="plan-notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}

            <details className="plan-details">
              <summary>
                Annahmen prüfen{assumed > 0 && <span className="plan-badge">{assumed} angenommen</span>}
                {plan.intentSource === 'regeln' && <span className="plan-badge">ohne Gemini gelesen</span>}
              </summary>
              <fieldset className="plan-fields">
                <legend className="visually-hidden">Felder des Wanderwunschs</legend>
                {(Object.keys(LABELS) as IntentKey[]).map((k) => (
                  <FieldInput key={k} k={k} intent={draft} onChange={setDraft} />
                ))}
                <button type="button" onClick={replan} disabled={busy !== null}>Mit diesen Angaben neu planen</button>
              </fieldset>
            </details>

            <details className="plan-details">
              <summary>Quellen zu den Zielen</summary>
              {plan.evidence.status === 'unavailable' ? (
                <p>Quellensuche nicht verfügbar ({plan.evidence.reason}). Planung ohne Quellen.</p>
              ) : plan.evidence.sources.length === 0 ? (
                <p>Keine benannten Ziele.</p>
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
          </>
        )}
      </section>
    </div>
  );
}
