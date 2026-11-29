import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { parseCommand, type LoadState } from '@wander/offline/companion';
import { CHIPS, meaning } from './facts.ts';
import { ask, baseEngine, commandText, config, keschStage, trainedEngine, type Asked } from './playground.ts';

const MB = (bytes: number) => Math.round(bytes / 1e6);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Load state of one engine, with a load() that never rejects into React. */
function useEngine(get: () => ReturnType<typeof trainedEngine>, autoLoadWhenCached: boolean) {
  const [state, setState] = useState<LoadState>(() => get().state());
  const [cached, setCached] = useState<boolean | null>(null);
  const load = useCallback(() => {
    void get()
      .load(setState)
      .catch(() => undefined);
  }, [get]);
  useEffect(() => {
    let live = true;
    void get()
      .isCached()
      .then((stored) => {
        if (!live) return;
        setCached(stored);
        if (stored && autoLoadWhenCached) load();
      })
      .catch(() => live && setCached(false));
    return () => {
      live = false;
    };
  }, [get, load, autoLoadWhenCached]);
  return { state, cached, load };
}

function StatusLine({ state, cached, bytes, name }: { state: LoadState; cached: boolean | null; bytes: number; name: string }) {
  if (state.state === 'downloading')
    return (
      <div className="mp-progress" role="status">
        <span>
          Downloading {name}: {Math.round(state.fraction * 100)} % of {MB(bytes)} MB
        </span>
        <progress max={1} value={state.fraction} />
      </div>
    );
  if (state.state === 'loading') return <p role="status">Opening {name} in WebAssembly …</p>;
  if (state.state === 'preparing') return <p role="status">Warming up {name} …</p>;
  if (state.state === 'ready')
    return (
      <p role="status" className="mp-ready">
        <strong>{upper(name)} is loaded in this tab</strong> ({(state.loadMs / 1000).toFixed(1)} s). It runs here, not on a server.
      </p>
    );
  if (state.state === 'error') return <p role="alert" className="mp-error">Could not load {name}: {state.message}</p>;
  return <p>{cached ? `${upper(name)} is stored on this device.` : `${upper(name)} is not on this device yet (${MB(bytes)} MB, downloaded once, then stored).`}</p>;
}

export function Playground() {
  const online = useOnline();
  const trained = useEngine(trainedEngine, true);
  const base = useEngine(baseEngine, false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Asked | null>(null);
  const [expected, setExpected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);
  const shown = useRef<HTMLDivElement>(null);

  // on a phone the answer sits below the chips: bring it into view
  useEffect(() => {
    if (result) shown.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [result]);

  // the stored stage is fetched in the background so the first question does not wait for it
  useEffect(() => void keschStage().catch(() => undefined), []);

  const submit = useCallback(
    async (sentence: string, expect: string | null) => {
      const clean = sentence.trim();
      if (!clean || busy) return;
      const id = ++asked.current;
      setBusy(true);
      setError(null);
      setExpected(expect);
      try {
        const next = await ask(clean, base.state.state === 'ready');
        if (asked.current === id) setResult(next);
      } catch (failure) {
        if (asked.current === id) setError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        if (asked.current === id) setBusy(false);
      }
    },
    [busy, base.state.state],
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(text, CHIPS.find((chip) => chip.text === text.trim())?.expected ?? null);
  };

  const ready = trained.state.state === 'ready';
  const working = ['downloading', 'loading', 'preparing'].includes(trained.state.state);
  const exchange = result?.exchange;
  const understood = exchange?.understood;
  const command = understood ? commandText(understood.command) : null;
  const raw = understood?.raw ? parseCommand(understood.raw) : null;

  return (
    <div className="mp-playground">
      <div className="mp-card mp-load">
        <div className="mp-load-head">
          <span className={`mp-net ${online ? 'is-online' : 'is-offline'}`}>{online ? 'Online' : 'Offline'}</span>
          <span className="mp-muted">wllama 2.3.7 · 1 thread · {config.model.name.replace(' (trainiert)', '')}</span>
        </div>
        <StatusLine state={trained.state} cached={trained.cached} bytes={config.model.bytes} name="the trained model" />
        {!ready && !working && (
          <button type="button" className="mp-button mp-primary" onClick={trained.load} disabled={!online && !trained.cached}>
            {trained.cached ? 'Load the model' : `Download the model (${MB(config.model.bytes)} MB)`}
          </button>
        )}
        {ready && (
          <p className="mp-offline-hint">
            <strong>Now go offline:</strong> switch on airplane mode and keep asking. Everything below runs on this device.
          </p>
        )}
      </div>

      <form className="mp-ask" onSubmit={onSubmit}>
        <label htmlFor="mp-question">Ask like a hiker on stage 2 of the Kesch-Trek (3 km after Grialetschhütte)</label>
        <div className="mp-ask-row">
          <input
            id="mp-question"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="e.g. how much climbing is left"
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" className="mp-button mp-primary" disabled={busy || !text.trim()}>
            {busy ? 'Thinking …' : 'Ask'}
          </button>
        </div>
        <div className="mp-chips" role="group" aria-label="Example questions">
          {CHIPS.map((chip) => (
            <button
              key={chip.text}
              type="button"
              className="mp-chip"
              disabled={busy}
              onClick={() => {
                setText(chip.text);
                void submit(chip.text, chip.expected);
              }}
            >
              <span className="mp-chip-kind">{chip.kind}</span>
              {chip.text}
            </button>
          ))}
        </div>
      </form>

      {error && <p role="alert" className="mp-error">{error}</p>}

      {exchange && understood && command && (
        <div className="mp-result" aria-live="polite" data-testid="result" ref={shown}>
          <div className="mp-badges">
            <span className={`mp-badge ${understood.source === 'modell' ? 'is-model' : 'is-rules'}`} data-testid="source">
              {understood.source === 'modell' ? 'Trained model' : ready ? 'Keyword rules' : 'Keyword rules (model not loaded yet)'}
            </span>
            <span className={`mp-badge ${understood.emergency.emergency ? 'is-hazard' : ''}`} data-testid="emergency">
              {understood.emergency.emergency
                ? `Emergency rule fired: “${understood.emergency.hits.join('”, “')}”`
                : 'No emergency rule fired'}
            </span>
            {understood.ms.model !== null && (
              <span className="mp-badge" data-testid="latency">
                Model {Math.round(understood.ms.model)} ms
                {understood.ms.tokens ? ` · ${understood.ms.tokens} tokens` : ''}
              </span>
            )}
            <span className="mp-badge">{online ? 'online' : 'offline'}</span>
          </div>

          <div className="mp-cols">
            <section className="mp-card">
              <h4>Command JSON</h4>
              <pre className="mp-json" data-testid="command">{command}</pre>
              <p className="mp-muted">→ {meaning(understood.command)}</p>
              {understood.raw && raw && commandText(raw) !== command && (
                <p className="mp-muted">
                  The model said <code>{understood.raw}</code>; {understood.note ?? 'the rules decided.'}
                </p>
              )}
              {understood.note && understood.source !== 'modell' && <p className="mp-muted">{understood.note}</p>}
              {expected && (
                <p className={expected === command ? 'mp-pass' : 'mp-fail'} data-testid="expected">
                  {expected === command ? '✓ as expected' : `✗ expected ${expected}`}
                </p>
              )}
            </section>
            {result.base && (
              <section className="mp-card mp-base">
                <h4>Base model, same sentence</h4>
                <pre className="mp-json">{result.base.text || '(nothing)'}</pre>
                <p className="mp-muted">
                  → {meaning(result.base.command)} · {Math.round(result.base.ms)} ms
                </p>
              </section>
            )}
          </div>

          <section className={`mp-card mp-answer ${exchange.answer.emergency ? 'is-emergency' : ''}`}>
            <h4>Answer, computed from the stored tour (no model involved)</h4>
            <p className="mp-answer-title" data-testid="answer-title">{exchange.answer.title}</p>
            {exchange.answer.lines.length > 0 && (
              <ul>
                {exchange.answer.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            {exchange.answer.emergency && (
              <p className="mp-emergency-numbers">
                {exchange.answer.emergency.numbers.map((entry) => (
                  <span key={entry.number}>
                    <strong>{entry.number}</strong> {entry.label}
                  </span>
                ))}
              </p>
            )}
            {exchange.answer.gaps.length > 0 && <p className="mp-muted">Gaps: {exchange.answer.gaps.join(' ')}</p>}
          </section>
        </div>
      )}

      <details className="mp-card mp-base-load">
        <summary>Compare live with the untrained base model</summary>
        <p>
          Loads the untrained LFM2.5-350M (229 MB, from Hugging Face) as a second model in this tab. Every question then
          runs through both. Two models need about twice the memory: use a laptop, not a phone.
        </p>
        <StatusLine state={base.state} cached={base.cached} bytes={229_312_224} name="the base model" />
        {base.state.state !== 'ready' && !['downloading', 'loading', 'preparing'].includes(base.state.state) && (
          <button type="button" className="mp-button" onClick={base.load} disabled={!online && !base.cached}>
            Load base model too (229 MB)
          </button>
        )}
        <p className="mp-muted">
          Live, the base model gets the app&apos;s short hint prompt; the recorded table below gave it the full task description.
        </p>
      </details>
    </div>
  );
}
