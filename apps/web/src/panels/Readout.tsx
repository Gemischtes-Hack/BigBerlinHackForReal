import type { SelectedMoment } from '../state/selection.ts';
import * as format from '../tour/format.ts';
import { evidenceFor, type Stage, type Tour } from '../tour/model.ts';
import { SeverityIcon } from '../ui/icons.tsx';

interface ReadoutProps {
  tour: Tour;
  stage: Stage;
  moment: SelectedMoment;
  /** Distinguishes the two places this is rendered: on the map and on the profile. */
  view: 'map' | 'profile';
  selectedHazardId: string | null;
}

/**
 * The selected place in words. The map callout and the profile both render
 * this one component from the same moment, so interval, route-local time and
 * conditions cannot differ between the two views.
 */
export function Readout({ tour, stage, moment, view, selectedHazardId }: ReadoutProps) {
  const weather = moment.weather;
  const evidence = evidenceFor(tour, stage.weatherEvidenceId);
  const zone = format.zoneName(moment.time, tour.timeZone);

  return (
    <div className="readout" data-view={view} data-testid={`readout-${view}`}>
      <p className="readout-place">
        <span data-field="distance">{format.kmPoint(moment.distanceM)}</span>
        <span aria-hidden="true"> · </span>
        <span data-field="time">
          {format.clock(moment.time, tour.timeZone)} Uhr <span className="visually-hidden">Ortszeit der Route, </span>
          <span className="readout-zone">{zone}</span>
        </span>
        <span aria-hidden="true"> · </span>
        <span data-field="elevation">{format.metres(moment.elevationM)}</span>
      </p>

      {weather ? (
        <dl className="readout-values">
          <div>
            <dt>Temperatur</dt>
            <dd data-field="temperature">
              {format.temperature(weather.temperatureC)}, gefühlt {format.temperature(weather.apparentTemperatureC)}
            </dd>
          </div>
          <div>
            <dt>Wind</dt>
            <dd data-field="wind">
              {format.speed(weather.windKmh)}, Böen {format.speed(weather.gustKmh)}
            </dd>
          </div>
          <div>
            <dt>Niederschlag</dt>
            <dd data-field="precipitation">{format.precipitation(weather.precipitationMmH)}</dd>
          </div>
          <div>
            <dt>Nullgradgrenze</dt>
            <dd data-field="freezing-level">{format.metres(weather.freezingLevelM)}</dd>
          </div>
        </dl>
      ) : (
        <p className="readout-missing" data-field="weather">
          Wetter {evidence ? format.evidenceStatusLabel[evidence.status] : format.NOT_CHECKED}
        </p>
      )}

      {weather && evidence?.status === 'stale' && (
        <p className="readout-missing" data-field="weather-age">
          Wetter veraltet{evidence.issuedAt ? ` · Stand ${format.stamp(evidence.issuedAt, tour.timeZone)}` : ''}
        </p>
      )}

      {moment.hazards.length > 0 ? (
        <ul className="readout-hazards" data-field="interval" aria-label="Hinweise an dieser Stelle">
          {moment.hazards.map((hazard) => (
            <li key={hazard.id} data-severity={hazard.severity} data-selected={hazard.id === selectedHazardId || undefined}>
              <SeverityIcon severity={hazard.severity} size={14} />
              <span>
                <span className="visually-hidden">{format.severityLabel[hazard.severity]}: </span>
                {hazard.label} · {format.kmRange(hazard.fromM, hazard.toM)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="readout-clear" data-field="interval">
          Kein Hinweis für diese Stelle erfasst
        </p>
      )}
    </div>
  );
}
