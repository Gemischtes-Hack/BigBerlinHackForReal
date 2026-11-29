import { useId, useState, type ReactNode } from 'react';
import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { evidenceFor, stageDurationS } from '../tour/model.ts';
import { ChevronIcon, SeverityIcon } from '../ui/icons.tsx';

/** Tour title with the departure in route-local time. */
export function TourHeader({ action, status, compact = false }: { action?: ReactNode; status?: ReactNode; compact?: boolean }) {
  const { tour, stage } = useSelection();
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const canCollapse = compact && Boolean(action || status);
  const date = format.shortDate(stage.departureAt, tour.timeZone);
  const time = format.clock(stage.departureAt, tour.timeZone);
  const zone = format.zoneName(stage.departureAt, tour.timeZone);
  return (
    <div className="tour-header panel" data-has-action={action ? 'true' : undefined}>
      <div className="tour-header-summary">
        <div className="tour-header-title">
          <h1 title={tour.title}>{tour.title}</h1>
          <p className="tour-when">
            <span>
              {date} · {time} <span className="visually-hidden">local time on the route, </span>
              {zone}
            </span>
            {tour.synthetic && (
              <span className="badge" data-testid="synthetic-badge" title="Generated sample data, no measurement or forecast">
                Sample data
              </span>
            )}
          </p>
        </div>
        {canCollapse && <button type="button" className="icon-button tour-header-toggle" aria-expanded={expanded}
          aria-controls={detailsId} aria-label={expanded ? 'Collapse tour actions' : 'Expand tour actions'}
          onClick={() => setExpanded(!expanded)}><ChevronIcon direction={expanded ? 'up' : 'down'} /></button>}
      </div>
      {(action || status) && <div className="tour-header-extra" id={detailsId} hidden={canCollapse && !expanded}>
        {status}
        {action && <div className="tour-header-action">{action}</div>}
      </div>}
    </div>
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
      <button type="button" className="icon-button" aria-label="Previous stage" disabled={stageIndex === 0} onClick={() => go(-1)}>
        <ChevronIcon direction="left" />
      </button>
      <div className="stage-title">
        <h2 title={stage.name}>{stage.name}</h2>
        <p aria-live="polite">
          Stage {stageIndex + 1} of {tour.stages.length} · start {format.clock(stage.departureAt, tour.timeZone)}, arrival{' '}
          {format.clock(stage.arrivalAt, tour.timeZone)}
        </p>
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label="Next stage"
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
        <dt>Distance</dt>
      </div>
      <div className="metric">
        <dd>{format.metres(climbing ? stage.ascentM : stage.descentM)}</dd>
        <dt>{climbing ? 'Ascent' : 'Descent'}</dt>
      </div>
      <div className="metric">
        <dd>{format.duration(stageDurationS(stage))}</dd>
        <dt>Walking time</dt>
      </div>
    </dl>
  );
}

/** The ordered list of hazard intervals; the same order numbers the map markers. */
export function HazardList() {
  const { tour, stage, selection, dispatch } = useSelection();
  return (
    <>
      {stage.hazards.length === 0 ? (
        <p className="empty-note" data-testid="no-hazards">
          No hazards recorded for this stage. This says nothing about conditions on the ground.
        </p>
      ) : (
        <ol className="hazard-list" aria-label="Hazards along the stage" data-testid="hazard-list">
          {stage.hazards.map((hazard, index) => {
            const selected = selection.hazardId === hazard.id;
            const passage = format.hazardPassageText(hazard, tour.timeZone);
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
                    <span className="hazard-label">{hazard.title}</span>
                    <span className="hazard-meta">
                      <span className="hazard-severity">{format.severityLabel[hazard.severity]}</span> ·{' '}
                      {format.hazardWhere(hazard, tour.timeZone)}
                    </span>
                    {passage && (
                      <span className="hazard-meta" data-testid="hazard-passage" data-active={hazard.passage.active}>
                        {passage}
                      </span>
                    )}
                  </span>
                </button>
                {selected && (
                  <div className="hazard-evidence" data-testid="hazard-evidence">
                    {hazard.detail && <p>{hazard.detail}</p>}
                    {hazard.evidenceIds.map((id) => {
                      const evidence = evidenceFor(tour, id);
                      return <p key={id}>Source: {evidence ? format.evidenceLine(evidence, tour.timeZone) : format.NOT_CHECKED}</p>;
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {stage.unassessed.length > 0 && (
        <details className="forecast-details">
          <summary>{stage.unassessed.length === 1 ? '1 unchecked section' : `${stage.unassessed.length} unchecked sections and topics`}</summary>
          <ul className="unassessed-list" aria-label="Unchecked sections" data-testid="unassessed">
          {stage.unassessed.map((entry) => (
            <li key={`${entry.evidenceId}-${entry.fromM}-${entry.categories.join(",")}`}>
              <strong>Not checked · {format.kmRange(entry.fromM, entry.toM)}</strong>
              <span>{format.unassessedCategories(entry)}</span>
              <span>{entry.reason}</span>
            </li>
          ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Every weather source of the tour with its own model and status, plus map credits. */
export function EvidenceNote({ mapSources }: { mapSources: string | null }) {
  const { tour } = useSelection();
  const weather = Object.values(tour.evidence).filter((evidence) => evidence.kind === 'weather' && evidence.provider.id !== 'wander-planner' && !evidence.detail?.startsWith('Für geplante Touren werden keine Einzelwerte'));
  return (
    <footer className="evidence-note" data-testid="weather-evidence">
      {weather.length === 0 && (
        <p data-status="not_checked">
          <strong>Weather:</strong> {format.NOT_CHECKED}
        </p>
      )}
      {weather.length > 0 && <details className="forecast-details">
        <summary>Weather sources</summary>
        {weather.map((evidence) => (
        <p key={evidence.id} data-status={evidence.statusNow} data-testid={`evidence-${evidence.id}`}>
          <strong>Weather:</strong> {format.evidenceLine(evidence, tour.timeZone)}
          {evidence.detail && <span className="evidence-detail"> {evidence.detail}</span>}
        </p>
        ))}
      </details>}
      {tour.notices.map((notice) => (
        <p key={notice}>{notice}</p>
      ))}
      {tour.synthetic && <p>Generated sample data. No measurement, no forecast, not for planning a real tour.</p>}
      {mapSources && (
        <p data-testid="map-sources">
          <strong>Map:</strong> {mapSources}
        </p>
      )}
    </footer>
  );
}
