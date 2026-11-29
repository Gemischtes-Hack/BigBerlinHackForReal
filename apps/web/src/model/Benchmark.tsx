import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { checkEmergency } from '@wander/offline/companion';
import { BENCH20, BENCH_FILE } from './benchmark-data.ts';
import { CHIPS, meaning } from './facts.ts';
import {
  checkStored,
  commandText,
  matches,
  MODEL_BYTES,
  models,
  onePerTab,
  order,
  run,
  want,
  type ModelView,
  type Output,
  type Which,
} from './playground.ts';

const MB = (bytes: number) => Math.round(bytes / 1e6);
const LABEL: Record<Which, string> = { base: 'Untrained base', trained: 'Trained with Distil Labs' };
const SUB: Record<Which, string> = { base: 'LFM2.5-350M, as released', trained: 'LFM2.5-350M after training (r11)' };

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

const busyLoading = (view: ModelView) => ['downloading', 'loading', 'preparing'].includes(view.load.state);

function ModelStatus({ which, view, online }: { which: Which; view: ModelView; online: boolean }) {
  const { load } = view;
  let line: string;
  if (load.state === 'downloading') line = `Downloading ${Math.round(load.fraction * 100)} % of ${MB(MODEL_BYTES[which])} MB`;
  else if (load.state === 'loading') line = 'Opening in WebAssembly …';
  else if (load.state === 'preparing') line = 'Warming up …';
  else if (load.state === 'ready') line = `In memory, in this tab (${(load.loadMs / 1000).toFixed(1)} s)`;
  else if (load.state === 'error') line = `Could not load: ${load.message}`;
  else if (view.stored) line = onePerTab ? 'Stored on this device; loads when it is its turn' : 'Stored on this device';
  else line = `Not on this device (${MB(MODEL_BYTES[which])} MB, once)`;
  const offerLoad = !busyLoading(view) && load.state !== 'ready' && !(onePerTab && view.stored && view.wanted);
  return (
    <div className={`bm-model is-${which}`} data-testid={`status-${which}`}>
      <span className="bm-label">{LABEL[which]}</span>
      <span className="bm-sub">{SUB[which]}</span>
      <span className={`bm-state ${load.state === 'error' ? 'is-error' : ''}`}>{line}</span>
      {load.state === 'downloading' && <progress max={1} value={load.fraction} />}
      {offerLoad && (
        <button type="button" className="mp-button" onClick={() => void want(which)} disabled={!online && !view.stored}>
          {which === 'base' ? `Load base model too (${MB(MODEL_BYTES.base)} MB)` : view.stored ? 'Load the trained model' : `Download the trained model (${MB(MODEL_BYTES.trained)} MB)`}
        </button>
      )}
    </div>
  );
}

function Answer({ which, output, expected, pending }: { which: Which; output: Output | undefined; expected: string | null; pending: boolean }) {
  const ok = output && expected ? matches(output, expected) : null;
  return (
    <div className={`bm-answer is-${which}`} data-testid={`answer-${which}`}>
      <span className="bm-label">{LABEL[which]}</span>
      {output ? (
        <>
          <pre className="mp-json">{output.command ? JSON.stringify(JSON.parse(commandText(output)) as unknown, null, 2) : commandText(output)}</pre>
          <span className="mp-muted">→ {meaning(output.command)}</span>
          <span className="bm-meta">
            {ok !== null && <strong className={ok ? 'mp-pass' : 'mp-fail'} data-testid={`verdict-${which}`}>{ok ? '✓ correct' : '✗ wrong'}</strong>}
            <span className="mp-muted">{Math.round(output.ms)} ms</span>
          </span>
        </>
      ) : (
        <span className="mp-muted">{pending ? 'Thinking …' : which === 'base' ? 'Load the base model to compare' : '—'}</span>
      )}
    </div>
  );
}

interface Row {
  text: string;
  gold: string;
  base?: Output;
  trained?: Output;
}

export function Benchmark() {
  const online = useOnline();
  const view = useSyncExternalStore(models.subscribe, models.get);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ sentence: string; expected: string | null; out: Partial<Record<Which, Output>> } | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => void checkStored().catch(() => undefined), []);

  // on a phone the answers sit below the chips: bring them into view for each new question
  const shown = useRef<HTMLDivElement>(null);
  const sentence = asked?.sentence;
  const round = useRef(0);
  useEffect(() => {
    if (sentence) shown.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [sentence, round.current]);

  const ask = useCallback(
    async (sentence: string, expected: string | null) => {
      const clean = sentence.trim();
      if (!clean || busy) return;
      setBusy('ask');
      setError(null);
      round.current += 1;
      setAsked({ sentence: clean, expected, out: {} });
      try {
        for (const which of order()) {
          const output = await run(which, clean);
          setAsked((current) => (current ? { ...current, out: { ...current.out, [which]: output } } : current));
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const runBenchmark = useCallback(async () => {
    if (busy) return;
    setBusy('bench');
    setError(null);
    const table: Row[] = BENCH20.map((item) => ({ text: item.text, gold: item.gold }));
    setRows(table.map((row) => ({ ...row })));
    try {
      if (!models.get().base.wanted) await want('base');
      // model by model, so a phone swaps memory once
      for (const which of order()) {
        for (let i = 0; i < table.length; i += 1) {
          table[i]![which] = await run(which, table[i]!.text);
          setRows(table.map((row) => ({ ...row })));
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(null);
    }
  }, [busy]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void ask(text, CHIPS.find((chip) => chip.text === text.trim())?.expected ?? null);
  };

  const score = (which: Which) => rows?.filter((row) => row[which] && matches(row[which], row.gold)).length ?? 0;
  const done = (which: Which) => rows?.filter((row) => row[which]).length ?? 0;
  const ready = view.trained.load.state === 'ready' || (onePerTab && view.trained.stored === true);
  const emergency = asked ? checkEmergency(asked.sentence) : null;

  return (
    <div className="bm">
      <div className="bm-status">
        <div className="bm-status-head">
          <span className={`mp-net ${online ? 'is-online' : 'is-offline'}`}>{online ? 'Online' : 'Offline'}</span>
          <span className="mp-muted">wllama 2.3.7 · WebAssembly · 1 thread</span>
        </div>
        <div className="bm-pair">
          <ModelStatus which="base" view={view.base} online={online} />
          <ModelStatus which="trained" view={view.trained} online={online} />
        </div>
        {onePerTab && (
          <p className="mp-muted">
            Phone mode: only one model stays in memory. The other is read again from this device when it is its turn, which adds a
            few seconds per switch.
          </p>
        )}
        {ready && (
          <p className="mp-offline-hint">
            <strong>Now go offline:</strong> switch on airplane mode and keep asking. Both models run on this device.
          </p>
        )}
      </div>

      <form className="mp-ask" onSubmit={onSubmit}>
        <label htmlFor="bm-question">Ask both models the same hiking question</label>
        <div className="mp-ask-row">
          <input
            id="bm-question"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="e.g. how much climbing is left"
            autoComplete="off"
            enterKeyHint="send"
          />
          <button type="submit" className="mp-button mp-primary" disabled={Boolean(busy) || !text.trim() || !ready}>
            {busy === 'ask' ? 'Thinking …' : 'Ask'}
          </button>
        </div>
        <div className="mp-chips" role="group" aria-label="Example questions">
          {CHIPS.map((chip) => (
            <button
              key={chip.text}
              type="button"
              className="mp-chip"
              disabled={Boolean(busy) || !ready}
              onClick={() => {
                setText(chip.text);
                void ask(chip.text, chip.expected);
              }}
            >
              <span className="mp-chip-kind">{chip.kind}</span>
              {chip.text}
            </button>
          ))}
        </div>
      </form>

      {error && <p role="alert" className="mp-error">{error}</p>}

      {asked && (
        <div className="bm-result" aria-live="polite" data-testid="result" ref={shown}>
          <p className="bm-question">“{asked.sentence}”</p>
          {asked.expected && (
            <p className="mp-muted">
              Expected <code className="mp-code">{asked.expected}</code>
            </p>
          )}
          <div className="bm-pair">
            <Answer which="base" output={asked.out.base} expected={asked.expected} pending={busy === 'ask' && view.base.wanted} />
            <Answer which="trained" output={asked.out.trained} expected={asked.expected} pending={busy === 'ask'} />
          </div>
          {emergency?.emergency && (
            <p className="bm-rule" data-testid="emergency">
              In the app the emergency rules fire first (“{emergency.hits.join('”, “')}”) and open the emergency screen, whatever a model
              says.
            </p>
          )}
        </div>
      )}

      <section className="bm-run" aria-labelledby="bm-run-title">
        <h3 id="bm-run-title">Run the benchmark</h3>
        <p>
          20 frozen held-out English questions, one per command family: the first sentence of each family in{' '}
          <code>{BENCH_FILE.path}</code> ({BENCH_FILE.sentences} sentences, sha256 <code title={BENCH_FILE.sha256}>{BENCH_FILE.sha256.slice(0, 12)}…</code>).
          No training row was taken from this file. Both models, raw: no emergency rules, no keyword fallback.
        </p>
        <button type="button" className="mp-button mp-primary" onClick={() => void runBenchmark()} disabled={Boolean(busy) || !ready}>
          {busy === 'bench' ? 'Running …' : view.base.wanted ? 'Run the benchmark (20 questions × 2 models)' : 'Run the benchmark (loads the base model too, 229 MB)'}
        </button>
        {rows && (
          <>
            <div className="bm-pair bm-score" data-testid="score">
              <div className="bm-model is-base">
                <span className="bm-label">{LABEL.base}</span>
                <strong data-testid="score-base">{score('base')}/{BENCH20.length}</strong>
                <span className="mp-muted">{done('base')} of {BENCH20.length} asked</span>
              </div>
              <div className="bm-model is-trained">
                <span className="bm-label">{LABEL.trained}</span>
                <strong data-testid="score-trained">{score('trained')}/{BENCH20.length}</strong>
                <span className="mp-muted">{done('trained')} of {BENCH20.length} asked</span>
              </div>
            </div>
            <ol className="bm-rows">
              {rows.map((row) => (
                <li key={row.text}>
                  <span className="bm-row-text">{row.text}</span>
                  <span className="bm-row-marks">
                    {(['base', 'trained'] as const).map((which) => {
                      const output = row[which];
                      const ok = output ? matches(output, row.gold) : null;
                      return (
                        <span key={which} className={`bm-mark is-${which} ${ok === null ? '' : ok ? 'is-ok' : 'is-wrong'}`} title={output ? commandText(output) : ''}>
                          {which === 'base' ? 'Base' : 'Trained'} {ok === null ? '…' : ok ? '✓' : '✗'}
                        </span>
                      );
                    })}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}
