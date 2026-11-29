import { STATE_LABEL } from './client.ts';
import { usePartnerStatus } from './usePartnerStatus.ts';
import './partners.css';

const time = (instant: string) => new Date(instant).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Diagnose: every partner technology with its live server-side check. */
export function PartnerStatus() {
  const { online, status, error, busy, reload } = usePartnerStatus();
  return (
    <section className="partners" aria-label="Partner technologies" data-testid="partner-status">
      <div className="partners-head">
        <h3>Partner technologies</h3>
        <button type="button" className="button" onClick={reload} disabled={!online || busy} data-testid="partner-recheck">
          {busy ? 'Checking …' : 'Recheck'}
        </button>
      </div>
      {!online && <p className="partners-note">Offline: partner checks need a connection.</p>}
      {online && error && <p className="partners-note" role="alert">{error}</p>}
      {status && (
        <>
          <ul className="partners-list">
            {status.partners.map((partner) => (
              <li key={partner.id} className="partners-row" data-testid={`partner-${partner.id}`} data-state={partner.state}>
                <span className="partners-name">
                  <strong>{partner.name}</strong>
                  <span className="partners-role">{partner.role}</span>
                </span>
                <span className="partners-badge" data-state={partner.state}>{STATE_LABEL[partner.state]}</span>
                <span className="partners-detail">
                  {partner.detail} · checked {time(partner.checkedAt)}
                </span>
              </li>
            ))}
          </ul>
          <p className="partners-note">Checked on the server, cached for 60 s. No keys leave the server.</p>
        </>
      )}
    </section>
  );
}
