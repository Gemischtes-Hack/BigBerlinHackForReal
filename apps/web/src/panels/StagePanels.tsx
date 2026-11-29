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
    <header className="tour-header panel" data-has-action={action ? 'true' : undefined}>
      <div className="tour-header-summary">
        <div className="tour-header-title">
          <h1 title={tour.title}>{tour.title}</h1>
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
        </div>
        {canCollapse && <button type="button" className="icon-button tour-header-toggle" aria-expanded={expanded}
          aria-controls={detailsId} aria-label={expanded ? 'Touraktionen einklappen' : 'Touraktionen ausklappen'}
          onClick={() => setExpanded(!expanded)}><ChevronIcon direction={expanded ? 'up' : 'down'} /></button>}
      </div>
      {(action || status) && <div className="tour-header-extra" id={detailsId} hidden={canCollapse && !expanded}>
        {status}
        {action && <div className="tour-header-action">{action}</div>}
      </div>}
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
        <h2 title={stage.name}>{stage.name}</h2>
        <p aria-live="polite">
          Etappe {stageIndex + 1} von {tour.stages.length} · Start {format.clock(stage.departureAt, tour.timeZone)}, Ankunft{' '}
          {format.clock(stage.arrivalAt, tour.timeZone)}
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
        <dd>{format.duration(stageDurationS(stage))}</dd>
        <dt>Gehzeit</dt>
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
          Für diese Etappe ist kein Hinweis erfasst. Das ist keine Aussage über die Verhältnisse vor Ort.
        </p>
      ) : (
        <ol className="hazard-list" aria-label="Hinweise entlang der Etappe" data-testid="hazard-list">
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
                      return <p key={id}>Quelle: {evidence ? format.evidenceLine(evidence, tour.timeZone) : format.NOT_CHECKED}</p>;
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
          <summary>{stage.unassessed.length === 1 ? '1 ungeprüfter Abschnitt' : `${stage.unassessed.length} ungeprüfte Abschnitte und Themen`}</summary>
          <ul className="unassessed-list" aria-label="Nicht geprüfte Abschnitte" data-testid="unassessed">
          {stage.unassessed.map((entry) => (
            <li key={`${entry.evidenceId}-${entry.fromM}-${entry.categories.join(",")}`}>
              <strong>Nicht geprüft · {format.kmRange(entry.fromM, entry.toM)}</strong>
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
  const weather = Object.values(tour.evidence).filter((evidence) => evidence.kind === 'weather' && !evidence.detail?.startsWith('Für geplante Touren werden keine Einzelwerte'));
  return (
    <footer className="evidence-note" data-testid="weather-evidence">
      {weather.length === 0 && (
        <p data-status="not_checked">
          <strong>Wetter:</strong> {format.NOT_CHECKED}
        </p>
      )}
      {weather.length > 0 && <details className="forecast-details">
        <summary>Wetterquellen</summary>
        {weather.map((evidence) => (
        <p key={evidence.id} data-status={evidence.statusNow} data-testid={`evidence-${evidence.id}`}>
          <strong>Wetter:</strong> {format.evidenceLine(evidence, tour.timeZone)}
          {evidence.detail && <span className="evidence-detail"> {evidence.detail}</span>}
        </p>
        ))}
      </details>}
      {tour.notices.map((notice) => (
        <p key={notice}>{notice}</p>
      ))}
      {tour.synthetic && <p>Erzeugte Beispieldaten. Keine Messung, keine Vorhersage, nicht für die Planung einer echten Tour.</p>}
      {mapSources && (
        <p data-testid="map-sources">
          <strong>Karte:</strong> {mapSources}
        </p>
      )}
    </footer>
  );
}
