import type { TourSupplyResults } from '@wander/supplies';
import { useEffect, useId, useRef, useState } from 'react';
import {
  MEAL_SLOTS,
  SHOPS,
  SUPPLY_COMMENT_LIMIT,
  canEstimateEnergy,
  missingForEnergy,
  planTotals,
  type GearLine,
  type GearResult,
  type MealsResult,
  type Profile,
  type RunCost,
  type TierPick,
  type TripSummary,
} from '@wander/supplies';
import { PROFILE_SAVED, SuppliesError, loadProfile, loadTourSupplies, requestGear, requestMeals } from './client.ts';
import './supplies.css';

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const kg = (g: number) => `${num.format(g / 1000)} kg`;
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const STEP_LABEL: Record<string, string> = {
  'Ausrüstung bestimmen': 'Ausrüstung für die Tour bestimmen',
  'Produkte recherchieren': 'Aktuelle Produkte und Preise suchen',
  recherchiert: 'Recherchiert',
  'Energiebedarf berechnen': 'Energiebedarf pro Tag berechnen',
  'Produkte suchen': 'Aktuelle Produkte suchen',
  'Verpflegungsplan erstellen': 'Verpflegungsplan erstellen',
};

type Run<T> = { state: 'idle' } | { state: 'running'; steps: { step: string; detail?: string }[] } | { state: 'done'; result: T } | { state: 'error'; error: SuppliesError };

/** Starts a streamed request on demand and keeps its progress; aborts on unmount. */
function useRun<T>(start: (signal: AbortSignal, onProgress: (step: string, detail?: string) => void, comment?: string) => Promise<T>) {
  const [run, setRun] = useState<Run<T>>({ state: 'idle' });
  const [last, setLast] = useState<T>();
  const [generatedAt, setGeneratedAt] = useState<string>();
  const restore = (record: { result: T; generatedAt: string } | undefined) => {
    if (!record || controller.current) return;
    setLast(record.result);
    setGeneratedAt(record.generatedAt);
    setRun({ state: 'done', result: record.result });
  };
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const go = (comment?: string) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setRun({ state: 'running', steps: [] });
    start(abort.signal, (step, detail) =>
      setRun((r) => (r.state === 'running' ? { state: 'running', steps: [...r.steps, detail ? { step, detail } : { step }] } : r)),
      comment,
    ).then(
      (result) => {
        if (abort.signal.aborted) return;
        controller.current = null;
        setLast(result);
        setGeneratedAt(new Date().toISOString());
        setRun({ state: 'done', result });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        controller.current = null;
        setRun({ state: 'error', error: error instanceof SuppliesError ? error : new SuppliesError('failed', 'Unerwarteter Fehler. Bitte erneut versuchen.') });
      },
    );
  };
  return { run, go, last, generatedAt, restore };
}

function Progress({ steps, label }: { steps: { step: string; detail?: string }[]; label: string }) {
  const done = steps.filter((s) => s.step === 'recherchiert').map((s) => s.detail);
  const main = steps.filter((s) => s.step !== 'recherchiert');
  const current = main.at(-1);
  return (
    <div className="sup-progress" role="status" aria-live="polite">
      <div className="sup-progress-head">
        <span className="sup-spinner" aria-hidden="true" />
        <span>{current ? `${STEP_LABEL[current.step] ?? current.step}${current.detail ? ` (${current.detail})` : ''} …` : `${label} …`}</span>
      </div>
      {done.length > 0 && (
        <ul className="sup-progress-done">
          {done.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      <p className="sup-muted">Dauert meist 15 bis 40 Sekunden.</p>
    </div>
  );
}

function ErrorBox({ error, retry }: { error: SuppliesError; retry: () => void }) {
  return (
    <div className="sup-error" role="alert">
      <p>{error.message}</p>
      {error.code === 'unauthenticated' ? (
        <a className="sup-button sup-button-quiet" href="/api/auth/login">
          Anmelden
        </a>
      ) : (
        <button type="button" className="sup-button sup-button-quiet" onClick={retry}>
          Erneut versuchen
        </button>
      )}
    </div>
  );
}

function CostLine({ cost }: { cost: RunCost }) {
  return (
    <p className="sup-cost">
      {cost.geminiCalls} {cost.geminiCalls === 1 ? 'KI-Aufruf' : 'KI-Aufrufe'} · {cost.tavilySearches} {cost.tavilySearches === 1 ? 'Websuche' : 'Websuchen'}{cost.cachedSearches ? ` (+${cost.cachedSearches} aus dem Zwischenspeicher)` : ''} · {num.format(cost.ms / 1000)} s
    </p>
  );
}

function Tier({ pick }: { pick: TierPick }) {
  return (
    <li className="sup-tier" data-tier={pick.tier}>
      <span className="sup-tier-label">{pick.tier}</span>
      <p className="sup-tier-name">
        {pick.brand && <span className="sup-tier-brand">{pick.brand}</span>} {pick.product}
      </p>
      <p className="sup-tier-price">
        {pick.priceEur != null ? eur.format(pick.priceEur) : <span className="sup-muted">Preis nicht gefunden</span>}
        {pick.priceEur != null && pick.priceUrl ? (
          <a className="sup-price-source" href={pick.priceUrl} target="_blank" rel="noopener noreferrer" title={pick.priceTitle}>
            bei {host(pick.priceUrl)}
          </a>
        ) : null}
      </p>
      {pick.why && <p className="sup-tier-why">{pick.why}</p>}
      <a className="sup-source" href={pick.sourceUrl} target="_blank" rel="noopener noreferrer" title={pick.sourceTitle}>
        Quelle: {host(pick.sourceUrl)}
        <span className="visually-hidden"> (öffnet in neuem Tab)</span>
      </a>
    </li>
  );
}

function MissingLine({ line }: { line: GearLine }) {
  const r = line.research;
  return (
    <li className="sup-gear-line" data-owned="false">
      <div className="sup-gear-head">
        <span className="sup-gear-mark sup-gear-mark-missing" aria-hidden="true" />
        <div>
          <p className="sup-gear-name">
            {line.name}
            <span className="visually-hidden">: fehlt</span>
          </p>
          <p className="sup-muted">{line.why}</p>
        </div>
        <span className="sup-tags">
          <span className="sup-tag">{line.category}</span>
          {line.optional && <span className="sup-tag sup-tag-soft">optional</span>}
          {line.from === 'ki' && <span className="sup-tag sup-tag-ai">für diese Tour</span>}
        </span>
      </div>
      {r?.status === 'ok' ? (
        <ul className="sup-tiers" aria-label={`Produktvorschläge für ${line.name}`}>
          {r.picks.map((p) => (
            <Tier key={p.tier} pick={p} />
          ))}
        </ul>
      ) : r ? (
        <p className="sup-research-note">{r.status === 'nicht-recherchiert' ? r.reason : `Keine belegbaren Produkte gefunden${r.reason ? `: ${r.reason}` : '.'}`}</p>
      ) : null}
    </li>
  );
}

function GearView({ result }: { result: GearResult }) {
  const missing = result.lines.filter((l) => !l.owned);
  const researched = missing.filter((l) => l.research?.status !== 'nicht-recherchiert');
  const later = missing.filter((l) => l.research?.status === 'nicht-recherchiert');
  const owned = result.lines.filter((l) => l.owned);
  const ownedWeight = owned.reduce((s, l) => s + (l.owned?.weightG ?? 0), 0);
  return (
    <div className="sup-stack">
      <div className="sup-stats">
        <div>
          <strong>{owned.length}</strong>
          <span>vorhanden</span>
        </div>
        <div>
          <strong>{missing.filter((l) => !l.optional).length}</strong>
          <span>fehlen</span>
        </div>
        <div>
          <strong>{missing.filter((l) => l.optional).length}</strong>
          <span>optional</span>
        </div>
        {ownedWeight > 0 && (
          <div>
            <strong>{kg(ownedWeight)}</strong>
            <span>eigenes Gear</span>
          </div>
        )}
      </div>
      {researched.length > 0 && (
        <section aria-labelledby="sup-missing">
          <h4 id="sup-missing" className="sup-h4">
            Fehlt noch
          </h4>
          <ul className="sup-gear">
            {researched.map((l) => (
              <MissingLine key={l.id} line={l} />
            ))}
          </ul>
        </section>
      )}
      {later.length > 0 && (
        <section aria-labelledby="sup-later">
          <h4 id="sup-later" className="sup-h4">
            {researched.length > 0 ? 'Ebenfalls sinnvoll' : 'Fehlt noch'}
          </h4>
          <ul className="sup-later">
            {later.map((l) => (
              <li key={l.id}>
                <span className="sup-gear-name">{l.name}</span>
                <span className="sup-muted">{l.why}</span>
                {l.optional && <span className="sup-tag sup-tag-soft">optional</span>}
                {l.from === 'ki' && <span className="sup-tag sup-tag-ai">für diese Tour</span>}
              </li>
            ))}
          </ul>
          <p className="sup-muted">{later[0]!.research?.reason} Trag vorhandene Teile in „Mein Gear“ ein, dann rücken diese nach.</p>
        </section>
      )}
      {owned.length > 0 && (
        <section aria-labelledby="sup-owned">
          <h4 id="sup-owned" className="sup-h4">
            Hast du schon
          </h4>
          <ul className="sup-owned">
            {owned.map((l) => (
              <li key={l.id}>
                <span className="sup-gear-mark sup-gear-mark-owned" aria-hidden="true">
                  ✓
                </span>
                <span>
                  <span className="sup-gear-name">{l.name}</span>
                  <span className="sup-muted">
                    {' '}
                    · dein {l.owned!.name}
                    {l.owned!.weightG ? `, ${num.format(l.owned!.weightG)} g` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="sup-notes">
        {result.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <CostLine cost={result.cost} />
    </div>
  );
}

function MealsView({ result }: { result: MealsResult }) {
  const { plan, balance, totals } = result;
  return (
    <div className="sup-stack">
      {plan.strategy && <p className="sup-lead">{plan.strategy}</p>}

      <section aria-labelledby="sup-energy">
        <h4 id="sup-energy" className="sup-h4">
          Energie pro Person
        </h4>
        <ul className="sup-balance">
          {balance.map((b) => {
            const e = result.energy.find((x) => x.day === b.day);
            const ratio = b.needKcal ? Math.min(b.plannedKcal / b.needKcal, 1.3) : 0;
            return (
              <li key={b.day} data-on-target={b.onTarget}>
                <div className="sup-balance-head">
                  <span className="sup-balance-day">Tag {b.day}</span>
                  <span>
                    <strong>{num.format(b.plannedKcal)}</strong> von {num.format(b.needKcal)} kcal
                  </span>
                  <span className={b.onTarget ? 'sup-ok' : 'sup-warn'}>
                    {b.deviation >= 0 ? '+' : '−'}
                    {num.format(Math.abs(b.deviation * 100))} %
                  </span>
                </div>
                <div className="sup-bar" role="img" aria-label={`Geplant ${Math.round(ratio * 100)} Prozent des Bedarfs`}>
                  <span style={{ width: `${(ratio / 1.3) * 100}%` }} />
                  <i style={{ left: `${(1 / 1.3) * 100}%` }} aria-hidden="true" />
                </div>
                {e && (
                  <p className="sup-muted">
                    Ruhe {num.format(e.restKcal)} + Wandern {num.format(e.hikeKcal)} kcal
                    {e.carbsOnTrailG ? ` · unterwegs ${e.carbsOnTrailG.min}–${e.carbsOnTrailG.max} g Kohlenhydrate` : ''}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="sup-days">
        <h4 id="sup-days" className="sup-h4">
          Mahlzeiten
        </h4>
        <div className="sup-days">
          {plan.days.map((d) => (
            <article key={d.day} className="sup-day">
              <header>
                <h5>Tag {d.day}</h5>
                <span className="sup-muted">{num.format(planTotals(d).kcal)} kcal</span>
              </header>
              {d.note && <p className="sup-day-note">{d.note}</p>}
              <dl>
                {MEAL_SLOTS.map((slot) => {
                  const meal = d.meals.find((m) => m.slot === slot);
                  if (!meal) return null;
                  return (
                    <div key={slot}>
                      <dt>{slot}</dt>
                      <dd>
                        <ul>
                          {meal.items.map((i, n) => (
                            <li key={n}>
                              <span>
                                {i.name}
                                {i.amount && <span className="sup-muted"> · {i.amount}</span>}
                                {i.origin !== 'mitnehmen' && <span className="sup-origin">{i.origin === 'unterkunft' ? 'Unterkunft' : 'unterwegs'}</span>}
                              </span>
                              <span className="sup-kcal">{num.format(i.kcal)}</span>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="sup-shopping">
        <h4 id="sup-shopping" className="sup-h4">
          Einkaufsliste{result.groupSize > 1 ? ` für ${result.groupSize} Personen` : ''}
        </h4>
        <div className="sup-stats">
          <div>
            <strong>{kg(totals.carriedWeightG)}</strong>
            <span>zu tragen ab Start</span>
          </div>
          <div>
            <strong>ca. {eur.format(totals.totalEur)}</strong>
            <span>davon {eur.format(totals.confirmedEur)} mit Quelle</span>
          </div>
        </div>
        <div className="sup-shops">
          {SHOPS.map((shop) => {
            const items = plan.shopping.filter((s) => s.shop === shop);
            if (!items.length) return null;
            return (
              <section key={shop} className="sup-shop" aria-label={shop}>
                <h5>{shop}</h5>
                <ul>
                  {items.map((s, n) => (
                    <li key={n}>
                      <label>
                        <input type="checkbox" />
                        <span>
                          <span className="sup-shop-product">{s.product}</span>
                          <span className="sup-muted">
                            {' '}
                            · {s.quantity}
                            {s.weightG ? ` · ${num.format(s.weightG)} g` : ''}
                          </span>
                          {s.example && <span className="sup-shop-example">z. B. {s.example}</span>}
                        </span>
                      </label>
                      <span className="sup-shop-price">
                        {s.priceFrom === 'quelle' && s.sourceUrl ? (
                          <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" title={`Preis laut ${host(s.sourceUrl)}`}>
                            {eur.format(s.priceEur)}
                          </a>
                        ) : (
                          <span title="Schätzung">ca. {eur.format(s.priceEur)}</span>
                        )}
                        {s.priceFrom !== 'quelle' && s.sourceUrl && (
                          <a className="sup-source" href={s.sourceUrl} target="_blank" rel="noopener noreferrer">
                            {host(s.sourceUrl)}
                          </a>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </section>

      {plan.fuel.length > 0 && (
        <section aria-labelledby="sup-fuel">
          <h4 id="sup-fuel" className="sup-h4">
            Snacks, Riegel und Gels
          </h4>
          <ul className="sup-fuel">
            {plan.fuel.map((f, n) => (
              <li key={n}>
                <p className="sup-gear-name">
                  {f.product} <span className="sup-muted">· {f.shop}</span>
                </p>
                <p>{f.why}</p>
                <p className="sup-muted">Wann: {f.when}</p>
                {f.sourceUrl && (
                  <a className="sup-source" href={f.sourceUrl} target="_blank" rel="noopener noreferrer">
                    Quelle: {host(f.sourceUrl)}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="sup-assumptions" className="sup-assumptions">
        <h4 id="sup-assumptions" className="sup-h4">
          Hinweise und Annahmen
        </h4>
        <ul className="sup-notes">
          {[...plan.notes, ...result.assumptions, 'Der Bedarf ist eine Schätzung aus Körperdaten und Etappen; er kann rund 15 % abweichen. „ca.“-Preise sind Schätzungen, verlinkte Preise stehen so in der Quelle.'].map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
      <CostLine cost={result.cost} />
    </div>
  );
}

function ProfilePrompt({ message }: { message: string }) {
  return (
    <div className="sup-prompt">
      <p className="sup-gear-name">Für die Verpflegung fehlt noch etwas.</p>
      <p>{message} Mit Gewicht und Größe rechnet Wander deinen Energiebedarf pro Tag aus und plant passende Mahlzeiten.</p>
      <a className="sup-button" href="#profil">
        Profil ergänzen
      </a>
    </div>
  );
}

function RevisionControls({ label, comment, onComment, onRun, running }: {
  label: string; comment: string; onComment(value: string): void; onRun(): void; running: boolean;
}) {
  return (
    <div className="sup-revision">
      <label>
        Änderungswunsch für {label} <span className="sup-muted">(optional)</span>
        <textarea rows={2} maxLength={SUPPLY_COMMENT_LIMIT} value={comment} onChange={(event) => onComment(event.currentTarget.value)} disabled={running} />
      </label>
      <button type="button" className="sup-button sup-button-quiet" onClick={onRun} disabled={running}>
        {comment.trim() ? `${label} anpassen` : `${label} neu planen`}
      </button>
    </div>
  );
}

/**
 * Gear and meals for one trip, two tabs. Runs only when the hiker asks
 * (each run calls paid providers). Reads profile and "Mein Gear" from the API.
 */
export function TripSupplies({ trip, routeId, snapshot }: { trip: TripSummary; routeId?: string | undefined; snapshot?: TourSupplyResults }) {
  const id = useId();
  const [tab, setTab] = useState<'gear' | 'meals'>(snapshot?.meals && !snapshot.gear ? 'meals' : 'gear');
  const [profile, setProfile] = useState<Profile | null>(null);
  const gear = useRun((signal, progress, comment) => requestGear(trip, signal, progress, routeId, comment));
  const meals = useRun((signal, progress, comment) => requestMeals(trip, signal, progress, routeId, comment));
  const [gearComment, setGearComment] = useState('');
  const [mealsComment, setMealsComment] = useState('');
  const [loadingSaved, setLoadingSaved] = useState(Boolean(routeId) && !snapshot);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (snapshot) {
      gear.restore(snapshot.gear);
      meals.restore(snapshot.meals);
      return;
    }
    let live = true;
    const refresh = () => loadProfile().then((doc) => live && setProfile(doc.profile), () => live && setProfile(null));
    void refresh();
    if (routeId) {
      setLoadingSaved(true);
      setLoadError('');
      void loadTourSupplies(routeId).then((saved) => {
        if (!live) return;
        gear.restore(saved.gear);
        meals.restore(saved.meals);
      }, () => {
        if (live) setLoadError('Gespeicherte Pläne konnten nicht geladen werden.');
      }).finally(() => {
        if (live) setLoadingSaved(false);
      });
    }
    window.addEventListener(PROFILE_SAVED, refresh);
    return () => {
      live = false;
      window.removeEventListener(PROFILE_SAVED, refresh);
    };
  }, [routeId, snapshot, loadAttempt]);

  const order = ['gear', 'meals'] as const;
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    // Two tabs: either arrow moves to the other one.
    const next = tab === 'gear' ? 'meals' : 'gear';
    setTab(next);
    tabs.current[order.indexOf(next)]?.focus();
  };
  if (loadingSaved) return <p role="status">Gespeicherte Pläne werden geladen …</p>;
  if (loadError) return <ErrorBox error={new SuppliesError('load-failed', loadError)} retry={() => setLoadAttempt((attempt) => attempt + 1)} />;

  const nights = trip.days.filter((d) => d.overnight !== 'none').length;
  const mealsBlocked = profile && !canEstimateEnergy(profile) ? missingForEnergy(profile) : null;
  const mealsError = meals.run.state === 'error' && meals.run.error.code === 'profile-incomplete' ? meals.run.error.message : null;

  return (
    <section className="sup" aria-label={`Ausrüstung und Verpflegung: ${trip.title}`}>
      <header className="sup-head">
        <h3>{trip.title}</h3>
        <p className="sup-muted">
          {trip.days.length} {trip.days.length === 1 ? 'Tag' : 'Tage'}
          {nights ? ` · ${nights} ${nights === 1 ? 'Nacht' : 'Nächte'}` : ''} · {trip.groupSize} {trip.groupSize === 1 ? 'Person' : 'Personen'} · bis {num.format(Math.max(...trip.days.map((d) => d.maxElevationM)))} m
        </p>
      </header>
      <div className="sup-tabs" role="tablist" aria-label="Bereich" onKeyDown={onKey}>
        {order.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${t}`}
            aria-controls={`${id}-panel-${t}`}
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
          >
            {t === 'gear' ? 'Ausrüstung' : 'Verpflegung'}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel-gear`} aria-labelledby={`${id}-tab-gear`} hidden={tab !== 'gear'} className="sup-panel">
        {!snapshot && gear.run.state === 'idle' && (
          <div className="sup-intro">
            <p>Wander prüft, was diese Tour verlangt, hakt ab, was in „Mein Gear“ steht, und sucht für fehlende Teile aktuelle Produkte in drei Preisklassen, jeweils mit Quelle.</p>
            <button type="button" className="sup-button" onClick={() => gear.go()}>
              Ausrüstung prüfen
            </button>
          </div>
        )}
        {snapshot && !snapshot.gear && <p>Für diese Tour wurde keine Ausrüstungsliste heruntergeladen.</p>}
        {gear.run.state === 'running' && <Progress steps={gear.run.steps} label="Ausrüstung prüfen" />}
        {gear.run.state === 'error' && <ErrorBox error={gear.run.error} retry={() => gear.go(gearComment)} />}
        {gear.last && (
          <>
            {!snapshot && <RevisionControls label="Ausrüstung" comment={gearComment} onComment={setGearComment}
              onRun={() => gear.go(gearComment)} running={gear.run.state === 'running'} />}
            <GearView result={gear.last} />
            {gear.generatedAt && <p className="sup-muted">Stand {new Date(gear.generatedAt).toLocaleString('de-DE')}</p>}
          </>
        )}
      </div>

      <div role="tabpanel" id={`${id}-panel-meals`} aria-labelledby={`${id}-tab-meals`} hidden={tab !== 'meals'} className="sup-panel">
        {!meals.last && (mealsBlocked || mealsError) ? (
          <ProfilePrompt message={mealsBlocked ?? mealsError ?? ''} />
        ) : (
          <>
            {!snapshot && meals.run.state === 'idle' && (
              <div className="sup-intro">
                <p>Aus deinem Profil und jeder Etappe rechnet Wander den Energiebedarf pro Tag und plant Frühstück, Unterwegs, Mittag und Abend, dazu eine Einkaufsliste für die Gruppe.</p>
                <button type="button" className="sup-button" onClick={() => meals.go()}>
                  Verpflegung planen
                </button>
              </div>
            )}
            {snapshot && !snapshot.meals && <p>Für diese Tour wurde kein Essensplan heruntergeladen.</p>}
            {meals.run.state === 'running' && <Progress steps={meals.run.steps} label="Verpflegung planen" />}
            {meals.run.state === 'error' && <ErrorBox error={meals.run.error} retry={() => meals.go(mealsComment)} />}
            {meals.last && (
              <>
                {!snapshot && <RevisionControls label="Verpflegung" comment={mealsComment} onComment={setMealsComment}
                  onRun={() => meals.go(mealsComment)} running={meals.run.state === 'running'} />}
                <MealsView result={meals.last} />
                {meals.generatedAt && <p className="sup-muted">Stand {new Date(meals.generatedAt).toLocaleString('de-DE')}</p>}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
