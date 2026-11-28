import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { evidenceFor, type Evidence } from '../tour/model.ts';
import { ChevronIcon, SeverityIcon } from '../ui/icons.tsx';

/** Tour title with the departure in route-local time. */
export function TourHeader() {
  const { tour, stage } = useSelection();
  const date = format.shortDate(stage.departure, tour.timeZone);
  const time = format.clock(stage.departure, tour.timeZone);
  const zone = format.zoneName(stage.departure, tour.timeZone);
  return (
    <header className="tour-header panel">
      <h1>{tour.title}</h1>
      <p className="tour-when">
        <span>
          {date} · {time} <span className="visually-hidden">Ortszeit der Route, </span>
          {zone}
        </span>
        {tour.synthetic && (
          <span className="badge" data-testid="synthetic-badge" title="Erzeugte Beispieldaten ohne Messung oder Vorhersage">
            Beispieldaten
          </span>
        )}
      </p>
    </header>
  );
}

export function StageSwitcher() {
  const { tour, stage, stageIndex, dispatch } = useSelection();
  const go = (offset: number) => {
    const next = tour.stages[stageIndex + offset];
    if (next) dispatch({ type: 'stage', stageId: next.id });
  };
  return (
    <div className="stage-switcher">
      <button type="button" className="icon-button" aria-label="Vorherige Etappe" disabled={stageIndex === 0} onClick={() => go(-1)}>
        <ChevronIcon direction="left" />
      </button>
      <div className="stage-title">
        <h2>{format.stageName(stage)}</h2>
        <p aria-live="polite">
          Etappe {stageIndex + 1} von {tour.stages.length} · Start {format.clock(stage.departure, tour.timeZone)}, Ankunft{' '}
          {format.clock(stage.arrival, tour.timeZone)}
        </p>
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label="Nächste Etappe"
        disabled={stageIndex === tour.stages.length - 1}
        onClick={() => go(1)}
      >
        <ChevronIcon direction="right" />
      </button>
    </div>
  );
}

export function Metrics() {
  const { stage } = useSelection();
  const climbing = stage.ascentM >= stage.descentM;
  return (
    <dl className="metrics" data-testid="metrics">
      <div className="metric">
        <dd>{format.km(stage.distanceM)} km</dd>
        <dt>Strecke</dt>
      </div>
      <div className="metric">
        <dd>{format.metres(climbing ? stage.ascentM : stage.descentM)}</dd>
        <dt>{climbing ? 'Aufstieg' : 'Abstieg'}</dt>
      </div>
      <div className="metric">
        <dd>{format.duration(stage.durationS)}</dd>
        <dt>Gehzeit</dt>
      </div>
    </dl>
  );
}

function evidenceLine(evidence: Evidence, timeZone: string): string {
  return [
    evidence.provider,
    evidence.model,
    evidence.issuedAt ? `Stand ${format.stamp(evidence.issuedAt, timeZone)}` : null,
    format.evidenceStatusLabel[evidence.status],
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The ordered list of hazard intervals; the same order numbers the map markers. */
export function HazardList() {
  const { tour, stage, selection, dispatch } = useSelection();
  if (stage.hazards.length === 0) {
    return <p className="empty-note">Für diese Etappe ist kein Hinweis erfasst. Das ist keine Aussage über die Verhältnisse vor Ort.</p>;
  }
  return (
    <ol className="hazard-list" aria-label="Hinweise entlang der Etappe" data-testid="hazard-list">
      {stage.hazards.map((hazard, index) => {
        const selected = selection.hazardId === hazard.id;
        const evidence = evidenceFor(tour, hazard.evidenceId);
        return (
          <li key={hazard.id} data-severity={hazard.severity}>
            <button
              type="button"
              className="hazard-row"
              aria-pressed={selected}
              data-testid={`hazard-${hazard.id}`}
              onClick={() => dispatch({ type: 'hazard', hazardId: hazard.id })}
            >
              <span className="hazard-icon">
                <SeverityIcon severity={hazard.severity} size={18} />
                <span className="hazard-number" aria-hidden="true">
                  {index + 1}
                </span>
              </span>
              <span className="hazard-text">
                <span className="hazard-label">{hazard.label}</span>
                <span className="hazard-meta">
                  <span className="hazard-severity">{format.severityLabel[hazard.severity]}</span> ·{' '}
                  {format.hazardWhere(hazard, tour.timeZone)}
                </span>
              </span>
            </button>
            {selected && (
              <p className="hazard-evidence" data-testid="hazard-evidence">
                Quelle: {evidence ? evidenceLine(evidence, tour.timeZone) : format.NOT_CHECKED}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Where the stage's weather comes from, or that it was not checked. */
export function EvidenceNote({ mapSources }: { mapSources: string | null }) {
  const { tour, stage } = useSelection();
  const evidence = evidenceFor(tour, stage.weatherEvidenceId);
  return (
    <footer className="evidence-note" data-testid="weather-evidence" data-status={evidence?.status ?? 'unavailable'}>
      <p>
        <strong>Wetter:</strong> {evidence ? evidenceLine(evidence, tour.timeZone) : format.NOT_CHECKED}
      </p>
      {tour.synthetic && <p>Erzeugte Beispieldaten. Keine Messung, keine Vorhersage, nicht für die Planung einer echten Tour.</p>}
      {mapSources && (
        <p data-testid="map-sources">
          <strong>Karte:</strong> {mapSources}
        </p>
      )}
    </footer>
  );
}
