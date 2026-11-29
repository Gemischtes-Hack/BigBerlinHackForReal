import { lazy, Suspense, useMemo, useState } from 'react';
import { COMPARE, EXPLORER, SETS, type SetKey } from './benchmark-data.ts';
import { BIGGER, ROUNDS } from './facts.ts';

// The playground pulls in the companion runtime; it loads after the page is on screen.
const Playground = lazy(() => import('./Playground.tsx').then((module) => ({ default: module.Playground })));

const SHORT: Record<SetKey, string> = {
  englisch: 'English',
  englisch2: 'Harder EN',
  sprache_en: 'Spoken EN',
  kesch: 'Kesch',
  sprache_kesch: 'Kesch spoken',
  gesperrt: 'German',
};

const pct = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })} %`;

function Json({ value, ok }: { value: string | null; ok?: boolean }) {
  return <code className={`mp-code ${ok === undefined ? '' : ok ? 'is-ok' : 'is-wrong'}`}>{value ?? '(no valid command)'}</code>;
}

function Bars() {
  const shown = SETS.filter((set) => set.key !== 'gesperrt');
  return (
    <figure className="mp-chart" aria-labelledby="mp-chart-caption">
      <div className="mp-legend" aria-hidden="true">
        <span><i className="mp-swatch is-base" /> Base LFM2.5-350M</span>
        <span><i className="mp-swatch is-trained" /> Trained with Distil Labs (r11)</span>
      </div>
      {shown.map((set) => (
        <div className="mp-bar-row" key={set.key}>
          <div className="mp-bar-label">
            {set.label} <span className="mp-muted">n = {set.n}</span>
          </div>
          <div className="mp-bar-track" role="img" aria-label={`${set.label}: base ${pct(set.base)}, trained ${pct(set.trained)}`}>
            <div className="mp-bar is-base" style={{ width: `${set.base}%` }}>
              <span>{pct(set.base)}</span>
            </div>
            <div className="mp-bar is-trained" style={{ width: `${set.trained}%` }}>
              <span>{pct(set.trained)}</span>
            </div>
          </div>
        </div>
      ))}
      <figcaption id="mp-chart-caption" className="mp-muted">
        Exact match of the whole command, held-out test sets frozen before training, same phone decoder for both models.
      </figcaption>
    </figure>
  );
}

function Explorer() {
  const [set, setSet] = useState<SetKey | 'all'>('all');
  const [only, setOnly] = useState<'all' | 'pass' | 'fail'>('all');
  const items = useMemo(
    () => EXPLORER.filter((item) => (set === 'all' || item.set === set) && (only === 'all' || (only === 'pass') === item.ok)),
    [set, only],
  );
  return (
    <div className="mp-explorer">
      <div className="mp-filters" role="group" aria-label="Filter test items">
        {(['all', ...SETS.map((entry) => entry.key)] as const).map((key) => (
          <button key={key} type="button" className="mp-chip" aria-pressed={set === key} onClick={() => setSet(key)}>
            {key === 'all' ? 'All sets' : SHORT[key]}
          </button>
        ))}
        <span className="mp-filter-gap" />
        {(['all', 'pass', 'fail'] as const).map((key) => (
          <button key={key} type="button" className="mp-chip" aria-pressed={only === key} onClick={() => setOnly(key)}>
            {key === 'all' ? 'Pass + fail' : key === 'pass' ? 'Pass' : 'Fail'}
          </button>
        ))}
      </div>
      <p className="mp-muted">
        {items.length} of {EXPLORER.length} sampled items (the first failures of each set plus evenly spaced passes, so failures are
        over-represented here; the rates are in the chart).
      </p>
      <ul className="mp-items">
        {items.map((item) => (
          <li key={`${item.set}:${item.text}`} className={item.ok ? 'is-ok' : 'is-wrong'}>
            <div className="mp-item-head">
              <span className={`mp-mark ${item.ok ? 'is-ok' : 'is-wrong'}`}>{item.ok ? '✓ pass' : '✗ fail'}</span>
              <span className="mp-muted">{SHORT[item.set]}</span>
            </div>
            <p className="mp-item-text">“{item.text}”</p>
            <div className="mp-item-json">
              <span className="mp-muted">expected</span> <Json value={item.gold} />
              {!item.ok && (
                <>
                  <span className="mp-muted">model</span> <Json value={item.trained} ok={false} />
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ModelPage() {
  const german = SETS.find((set) => set.key === 'gesperrt')!;
  return (
    <div className="mp">
      <header className="mp-top">
        <a href="/" className="mp-brand">Wander</a>
        <span className="mp-muted">Distil Labs · Going Offline</span>
      </header>

      <section className="mp-hero">
        <p className="mp-kicker">The model behind Wander&apos;s trail companion</p>
        <h1>A 229 MB model that runs on your phone, offline</h1>
        <p className="mp-lead">
          A hiker asks a question out loud. The model turns it into <strong>one JSON command</strong>, and the app computes the
          answer from the tour stored on the phone. Emergency rules run first, the model never judges safety.
        </p>
        <ol className="mp-flow" aria-label="How a question is answered">
          <li><span>1</span>Spoken question</li>
          <li className="is-hazard"><span>2</span>Emergency rules</li>
          <li className="is-model"><span>3</span>Trained model → command JSON</li>
          <li><span>4</span>Answer from the stored tour</li>
        </ol>
        <dl className="mp-facts">
          <div><dt>Student, browser</dt><dd>LFM2.5-350M, 229 MB</dd></div>
          <div><dt>Student, native iPhone</dt><dd>LFM2.5-1.2B, 731 MB</dd></div>
          <div><dt>Teacher</dt><dd>Kimi K3.1 Pro, open weights</dd></div>
          <div><dt>Training</dt><dd>Distil Labs, 8,546 synthetic rows</dd></div>
        </dl>
        <a className="mp-button mp-primary" href="#try">Try it in this browser</a>
      </section>

      <section id="try" className="mp-section">
        <h2>Try it yourself</h2>
        <p>
          This is the trained 350M model (run r11) running <strong>inside this page</strong> with WebAssembly: the same runtime,
          constrained decoder and command schema as the app. Load it once, then switch on airplane mode.
        </p>
        <Suspense fallback={<p role="status" className="mp-card">Opening the playground …</p>}>
          <Playground />
        </Suspense>
      </section>

      <section className="mp-section">
        <h2>Base vs trained</h2>
        <p>
          Twelve sentences from the held-out test sets. <strong>Recorded with the same decoder</strong> (llama.cpp, Q4_K_M, the
          phone&apos;s constrained decoding); the base model got the full task description, the trained one only
          &quot;Befehl als JSON.&quot;
        </p>
        <div className="mp-table-wrap">
          <table className="mp-table mp-compare">
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Base</th>
                <th scope="col">Trained</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((row) => (
                <tr key={row.text}>
                  <th scope="row">
                    “{row.text}”<span className="mp-muted"> · {SHORT[row.set]}</span>
                  </th>
                  <td data-label="Base"><Json value={row.base} ok={row.base === row.gold} /></td>
                  <td data-label="Trained">
                    <Json value={row.trained} ok={row.trained === row.gold} />
                    {row.trained !== row.gold && <span className="mp-muted"> expected <Json value={row.gold} /></span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mp-section">
        <h2>Results</h2>
        <Bars />

        <div className="mp-tiles">
          <div className="mp-tile">
            <strong>100 %</strong>
            <span>emergencies caught with the rules on all development sets (90/90; model alone 88/90)</span>
          </div>
          <div className="mp-tile">
            <strong>0.9 %</strong>
            <span>false alarms with the rules (11 of 1,205 non-emergency sentences)</span>
          </div>
          <div className="mp-tile">
            <strong>93.3 % vs 94–96 %</strong>
            <span>student vs teacher on the Distil platform test (base 0 %)</span>
          </div>
          <div className="mp-tile">
            <strong>30–130 ms</strong>
            <span>per question, native on an iPhone 14 · about 2 s in iPhone Safari</span>
          </div>
        </div>

        <h3>All sets, both students</h3>
        <div className="mp-table-wrap">
          <table className="mp-table mp-num">
            <thead>
              <tr>
                <th scope="col">Set</th>
                <th scope="col">n</th>
                <th scope="col">Base 350M</th>
                <th scope="col">Trained 350M</th>
                <th scope="col">{BIGGER.name}</th>
              </tr>
            </thead>
            <tbody>
              {SETS.map((set) => (
                <tr key={set.key}>
                  <th scope="row">{set.label}</th>
                  <td>{set.n}</td>
                  <td>{pct(set.base)}</td>
                  <td><strong>{pct(set.trained)}</strong></td>
                  <td>{BIGGER.results[set.key] === undefined ? '–' : pct(BIGGER.results[set.key]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mp-muted">
          The 350M model ({SETS[0]!.medianMs}–{Math.max(...SETS.map((set) => set.medianMs))} ms median on a laptop) runs in the
          browser; the {BIGGER.name} ({BIGGER.sizeMB} MB) runs in the {BIGGER.where}. Bigger is not automatically better: an
          earlier 1.2B run missed two of the Kesch demo questions that the 350M model got right.
        </p>

        <h3>Size and speed</h3>
        <div className="mp-table-wrap">
          <table className="mp-table">
            <tbody>
              <tr><th scope="row">Trained 350M, iPhone Safari (wllama, 1 thread)</th><td>about 2 s per question</td></tr>
              <tr><th scope="row">Trained 350M, native iPhone 14 (llama.cpp, Metal)</th><td>30–130 ms per question</td></tr>
              <tr><th scope="row">Trained 350M, laptop (llama.cpp)</th><td>73–108 ms median; base 344–432 ms with its long prompt</td></tr>
              <tr><th scope="row">Large cloud model with the full task prompt (reference)</th><td>94 % on the English set, about 8 s per question, needs a network</td></tr>
            </tbody>
          </table>
        </div>

        <h3>Iterations</h3>
        <ol className="mp-rounds">
          {ROUNDS.map((round) => (
            <li key={round.id} className={round.kept ? '' : 'is-rejected'}>
              <span className="mp-round-id">{round.id}</span>
              <div>
                <strong>{round.title}</strong> <span className="mp-round-result">{round.result}</span>
                <p>{round.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <p className="mp-footnote">
          <strong>Honest footnotes.</strong> German is our weakest language: on a locked German set the 350M model reaches{' '}
          {pct(german.trained)} and the 1.2B {pct(BIGGER.results['gesperrt']!)} (base {pct(german.base)}, which got the short
          prompt there); with the rules, 9 of 10 locked German emergencies are caught (a typo, &quot;hilffe schnell&quot;, is
          missed). All training and test sentences are synthetic, written by open-weight models; &quot;spoken&quot; means an
          imitation of speech recognition errors, not recordings. A wrong command leads to an unhelpful calculation, never to an
          all-clear: &quot;Is it safe?&quot; always returns <code>unklar</code>.
        </p>
      </section>

      <section className="mp-section">
        <h2>Test-set explorer</h2>
        <Explorer />
      </section>

      <footer className="mp-footer">
        <a href="/">Open the Wander app</a>
        <span className="mp-muted">Model weights served for this demo with permission of Distil Labs.</span>
      </footer>
    </div>
  );
}
