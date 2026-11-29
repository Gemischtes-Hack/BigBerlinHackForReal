import { lazy, Suspense, useMemo, useState } from 'react';
import { COMPARE as ALL_COMPARE, EXPLORER as ALL_EXPLORER, SETS as ALL_SETS, type SetKey } from './benchmark-data.ts';

// The model is meant for any hike: the page reports the general English sets (and German as a footnote);
// the route-specific Kesch sets stay in the recorded data, not on the page.
const GENERAL = (key: SetKey) => key !== 'kesch' && key !== 'sprache_kesch';
const SETS = ALL_SETS.filter((set) => GENERAL(set.key));
const COMPARE = ALL_COMPARE.filter((row) => GENERAL(row.set));
const EXPLORER = ALL_EXPLORER.filter((item) => GENERAL(item.set));
import { BIGGER, ROUNDS } from './facts.ts';

// The live comparison pulls in the model runtime; it loads after the page is on screen.
const Benchmark = lazy(() => import('./Benchmark.tsx').then((module) => ({ default: module.Benchmark })));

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
        <span><i className="mp-swatch is-base" /> UNTRAINED BASE</span>
        <span><i className="mp-swatch is-trained" /> TRAINED WITH DISTIL LABS</span>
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
        <p className="mp-kicker">We took &quot;Going Offline&quot; literally.</p>
        <h1>Benchmark: base model vs. trained model — try it yourself</h1>
        <p className="mp-lead">
          Same 350M model, same prompt, same decoder, both running in this browser.{' '}
          <strong>Left: untrained</strong> (LFM2.5-350M base). <strong>Right: after Distil Labs training</strong> (r11).
        </p>
        <div className="bm-pair bm-heads" aria-hidden="true">
          <div className="bm-model is-base"><span className="bm-label">Untrained base</span><span className="bm-sub">229 MB · 4-bit</span></div>
          <div className="bm-model is-trained"><span className="bm-label">Trained with Distil Labs</span><span className="bm-sub">229 MB · 4-bit</span></div>
        </div>
        <p className="mp-muted">
          The task: a hiker&apos;s question → one JSON command; Wander then answers from the tour stored on the phone.

        </p>
      </section>

      <section id="try" className="mp-section">
        <h2>Try it yourself</h2>
        <Suspense fallback={<p role="status" className="mp-card">Opening the benchmark …</p>}>
          <Benchmark />
        </Suspense>
      </section>

      <section className="mp-section">
        <h2>Recorded: base vs trained</h2>
        <p>
          {COMPARE.length} sentences from the held-out English test sets, recorded on a laptop. <strong>Recorded with the same decoder</strong> (llama.cpp, Q4_K_M, the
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
        <h2>Full recorded results</h2>
        <Bars />

        <div className="mp-tiles">
          <div className="mp-tile">
            <strong>93.3 % vs 94–96 %</strong>
            <span>student vs teacher on the Distil platform test (base 0 %)</span>
          </div>
          <div className="mp-tile">
            <strong>229 MB</strong>
            <span>350M parameters in 4 bit: fits and runs on a phone</span>
          </div>
          <div className="mp-tile">
            <strong>30–130 ms</strong>
            <span>per question, native on an iPhone 14</span>
          </div>
          <div className="mp-tile">
            <strong>about 2 s</strong>
            <span>per question in iPhone Safari, as on this page</span>
          </div>
        </div>
        <p className="mp-muted">
          Emergencies are not left to the model: in the app fixed rules always run first and open the emergency screen.
        </p>

        <h3>Both students, all general sets</h3>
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
          browser; the {BIGGER.name} ({BIGGER.sizeMB} MB) runs in the {BIGGER.where}.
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
          <strong>Honest footnotes.</strong> In the live benchmark both models get the same short prompt (&quot;Befehl als
          JSON.&quot;); in the recorded runs the base model got the full task description instead, which helps it. German is our weakest language: on a locked German set the 350M model reaches{' '}
          {pct(german.trained)} and the 1.2B {pct(BIGGER.results['gesperrt']!)} (base {pct(german.base)}, which got the short
          prompt there). All training and test sentences are synthetic, written by open-weight models; &quot;spoken&quot; means an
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
