import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { History, type Intent, type IntentKey, type RevisionAction } from '@wander/planning';
import { usePreferences } from '../ui/hooks.ts';
import { requestPlan, requestReplan, requestRevision, type PlanResult } from './client.ts';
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
    if (autoSubmit) submit(external);
  }, [external, autoSubmit, submit]);

  useEffect(() => {
    const onSentence = (event: Event) => {
      const { text, submit: go } = (event as CustomEvent<PlanningSentenceDetail>).detail;
      setSentence(text);
      if (go) submit(text);
    };
    window.addEventListener(PLANNING_SENTENCE_EVENT, onSentence);
    return () => window.removeEventListener(PLANNING_SENTENCE_EVENT, onSentence);
  }, [submit]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(sentence);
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

  return (
    <div className="plan-app">
      <PlanMap plan={plan} selected={selected} theme={theme} />
      <section className="plan-panel panel" aria-label="Route planen">
        <form onSubmit={onSubmit} className="plan-prompt">
          <label htmlFor="plan-sentence">Wanderwunsch</label>
          <textarea
            id="plan-sentence"
            data-testid="planning-sentence"
            rows={2}
            value={sentence}
            placeholder="z. B. Rundweg am Spitzingsee, 12 km, zum Soinsee und zur Rotwandhütte"
            onChange={(e) => setSentence(e.target.value)}
          />
          <div className="plan-row">
            <button type="submit" disabled={busy !== null}>Planen</button>
            {busy !== null && (
              <>
                <span role="status">{busy} …</span>
                <button type="button" onClick={() => abort.current?.abort()}>Abbrechen</button>
              </>
            )}
          </div>
        </form>
        {error && <p role="alert" className="plan-error">{error}</p>}

        {plan && draft && (
          <>
            <fieldset className="plan-fields">
              <legend>Annahmen prüfen {plan.intentSource === 'regeln' && '(ohne Gemini gelesen)'}</legend>
              {(Object.keys(LABELS) as IntentKey[]).map((k) => (
                <FieldInput key={k} k={k} intent={draft} onChange={setDraft} />
              ))}
              <button type="button" onClick={replan} disabled={busy !== null}>Mit diesen Feldern neu planen</button>
            </fieldset>

            {plan.summary && <p className="plan-summary">Revision {plan.revision}: {plan.summary}</p>}
            <div className="plan-row" role="group" aria-label="Route ändern">
              <button type="button" onClick={() => reviseWith('shorter')} disabled={busy !== null}>Kürzer</button>
              <button type="button" onClick={() => reviseWith('reverse')} disabled={busy !== null}>Richtung umkehren</button>
              <button type="button" onClick={() => reviseWith('meal')} disabled={busy !== null}>Einkehr</button>
              <button type="button" onClick={undo} disabled={!history.current.canUndo || busy !== null}>Rückgängig</button>
            </div>

            <ul className="plan-alts" aria-label="Gemessene Varianten">
              {plan.alternatives.map((alt) => (
                <li key={alt.id}>
                  <button type="button" aria-pressed={alt.id === selected} onClick={() => setSelected(alt.id)}>
                    <strong>{alt.label}</strong> {alt.measures.distanceKm} km · ↑ {alt.measures.ascentM} hm · ↓ {alt.measures.descentM} hm ·{' '}
                    {Math.floor(alt.measures.durationMin / 60)} h {alt.measures.durationMin % 60} min
                  </button>
                  <ul className="plan-explain">
                    {alt.matches.map((m) => <li key={m} data-kind="match">✓ {m}</li>)}
                    {alt.misses.map((m) => <li key={m} data-kind="miss">✗ {m}</li>)}
                  </ul>
                </li>
              ))}
            </ul>

            {plan.notes.length > 0 && <ul className="plan-notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}

            <section aria-label="Quellen">
              <h2>Quellen</h2>
              {plan.evidence.status === 'unavailable' ? (
                <p>Quellensuche nicht verfügbar ({plan.evidence.reason}). Planung ohne Quellen.</p>
              ) : plan.evidence.sources.length === 0 ? (
                <p>Keine benannten Ziele.</p>
              ) : (
                <ul className="plan-sources">
                  {plan.evidence.sources.map((s) => (
                    <li key={s.url}>
                      <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> – {s.place}, abgerufen {new Date(s.retrievedAt).toLocaleString('de-DE')}.{' '}
                      <em>{s.note}</em>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  );
}
