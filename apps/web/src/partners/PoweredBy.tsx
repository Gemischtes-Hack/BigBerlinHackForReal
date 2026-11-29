import { PARTNER_NAMES, STATE_LABEL } from './client.ts';
import { usePartnerStatus } from './usePartnerStatus.ts';
import './partners.css';

/** One compact line naming the partner technologies, with a live dot each; links to Diagnose. */
export function PoweredBy({ className = '' }: { className?: string }) {
  const { status } = usePartnerStatus();
  const states = new Map(status?.partners.map((partner) => [partner.id, partner]) ?? []);
  return (
    <a className={`powered-by ${className}`.trim()} href="#/diagnose" data-testid="powered-by" aria-label="Powered by our partner technologies, open the partner status">
      <span className="powered-by-label">Powered by</span>
      {PARTNER_NAMES.map(({ id, name }, index) => {
        const partner = states.get(id);
        return (
          <span key={id} className="powered-by-item" data-testid={`powered-${id}`}>
            {partner && <span className="powered-by-dot" data-state={partner.state} title={STATE_LABEL[partner.state]} aria-label={STATE_LABEL[partner.state]} />}
            {partner?.name ?? name}
            {index < PARTNER_NAMES.length - 1 ? <span aria-hidden="true"> ·</span> : null}
          </span>
        );
      })}
    </a>
  );
}
