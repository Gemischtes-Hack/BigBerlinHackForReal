import { useEffect, useState } from 'react';
import { loadPartnerStatus, STATE_LABEL, type PartnerHealth, type PartnerId } from '../client.ts';
import { AIKIDO, PARTNER_CARDS, REPO, repoFile, SECURITY_MEASURES, type PartnerCard } from './data.ts';

type Check = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; byId: Map<PartnerId, PartnerHealth>; checkedAt: string };

/** The public partner check (no session, no secrets), asked once per visit. */
function usePartnerCheck(): Check {
  const [check, setCheck] = useState<Check>({ kind: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    loadPartnerStatus(AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]))
      .then((view) => setCheck({ kind: 'done', byId: new Map(view.partners.map((p) => [p.id, p])), checkedAt: view.checkedAt }))
      .catch(() => { if (!controller.signal.aborted) setCheck({ kind: 'failed' }); });
    return () => controller.abort();
  }, []);
  return check;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function Status({ card, check }: { card: PartnerCard; check: Check }) {
  let tone: string;
  let label: string;
  let detail = '';
  if (card.fixedStatus) {
    ({ tone, label, detail } = card.fixedStatus);
  } else if (check.kind === 'loading') {
    tone = 'loading';
    label = 'Checking …';
  } else {
    const health = check.kind === 'done' && card.status ? check.byId.get(card.status) : undefined;
    if (!health) {
      tone = 'off';
      label = 'Status unavailable';
      detail = 'The live check did not answer';
    } else {
      tone = health.state;
      label = STATE_LABEL[health.state];
      detail = `${health.detail}${health.detail ? ' · ' : ''}checked ${time(health.checkedAt)}`;
    }
  }
  return (
    <p className="pp-status" data-tone={tone}>
      <span className="pp-dot" aria-hidden="true" />
      <strong>{label}</strong>
      {detail && <span className="pp-status-detail">{detail}</span>}
    </p>
  );
}

function Card({ card, check }: { card: PartnerCard; check: Check }) {
  return (
    <article className="pp-card" id={card.key} aria-labelledby={`${card.key}-name`}>
      <div className="pp-card-head">
        <h3 id={`${card.key}-name`}>{card.name}</h3>
        <Status card={card} check={check} />
      </div>
      <p className="pp-pitch">{card.pitch}</p>
      <div className={card.shot ? 'pp-body' : 'pp-body pp-body-noshot'}>
        {card.shot && (
          <figure className="pp-shot">
            <img src={`/partners/${card.key}.webp`} alt={card.shot} width={120} height={160} loading="lazy" decoding="async" />
          </figure>
        )}
        <div>
          <h4>Where in the app</h4>
          <ul className="pp-where">
            {card.where.map((where) => <li key={where}>{where}</li>)}
          </ul>
        </div>
      </div>
      <h4>How</h4>
      <ul className="pp-details">
        {card.details.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <h4>Code</h4>
      <ul className="pp-code">
        {card.code.map((path) => (
          <li key={path}><a href={repoFile(path)} target="_blank" rel="noopener noreferrer"><code>{path}</code></a></li>
        ))}
      </ul>
      {card.link && <a className="pp-cta" href={card.link.href}>{card.link.label} →</a>}
    </article>
  );
}

export function PartnersPage() {
  const check = usePartnerCheck();
  return (
    <div className="pp">
      <header className="pp-top">
        <a href="/try" className="pp-brand">Wander</a>
        <a href="/benchmark" className="pp-top-link">Benchmark</a>
      </header>

      <section className="pp-hero">
        <p className="pp-kicker">BigBerlinHack 2026</p>
        <h1>Partner technologies in Wander</h1>
        <p className="pp-lead">
          Wander plans a hut tour from one sentence, checks the weather along the route and keeps answering on the trail
          without signal. Here is where each partner technology does its part.
        </p>
        <p className="pp-checked" role="status">
          {check.kind === 'loading' && 'Asking the live server for each partner …'}
          {check.kind === 'failed' && 'The live partner check is not reachable right now; the cards still show where each partner is used.'}
          {check.kind === 'done' && `Live status from the hosted app, checked ${time(check.checkedAt)}. No keys or numbers are shown.`}
        </p>
        <nav aria-label="Partners" className="pp-jump">
          {[...PARTNER_CARDS, AIKIDO].map((card) => <a key={card.key} href={`#${card.key}`}>{card.name}</a>)}
        </nav>
      </section>

      <section className="pp-section" aria-labelledby="pp-partners">
        <h2 id="pp-partners">Partners</h2>
        <div className="pp-grid">
          {PARTNER_CARDS.map((card) => <Card key={card.key} card={card} check={check} />)}
        </div>
      </section>

      <section className="pp-section" aria-labelledby="pp-security">
        <h2 id="pp-security">Security</h2>
        <div className="pp-grid">
          <Card card={AIKIDO} check={check} />
          <article className="pp-card" aria-labelledby="pp-measures">
            <h3 id="pp-measures">What we did</h3>
            <ul className="pp-measures">
              {SECURITY_MEASURES.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <a className="pp-cta" href={repoFile('SECURITY.md')} target="_blank" rel="noopener noreferrer">SECURITY.md on GitHub →</a>
          </article>
        </div>
      </section>

      <footer className="pp-footer" aria-labelledby="pp-try">
        <h2 id="pp-try">Try it</h2>
        <ul className="pp-entries">
          <li><a href="/app"><strong>/app</strong><span>Sign in with an account</span></a></li>
          <li><a href="/try"><strong>/try</strong><span>Guest demo, no login</span></a></li>
          <li><a href="/benchmark"><strong>/benchmark</strong><span>Base vs trained model, offline in your browser</span></a></li>
        </ul>
        <p className="pp-muted">
          Source: <a href={REPO} target="_blank" rel="noopener noreferrer">Gemischtes-Hack/BigBerlinHackForReal</a>. Screenshots are from the app during the hackathon.
        </p>
      </footer>
    </div>
  );
}
