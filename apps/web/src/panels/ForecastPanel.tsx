import type { StartResponse } from '../forecast/overlay.ts';
import { timedHazards } from '../forecast/overlay.ts';
import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { LoadingIndicator } from '../ui/Notifications.tsx';
import { SeverityIcon } from '../ui/icons.tsx';

export const SHIFT_STEP_MIN = 15;
export const SHIFT_MIN = -120;
export const SHIFT_MAX = 240;

export type ForecastState =
  | { status: 'loading'; data: StartResponse | null }
  | { status: 'ready'; data: StartResponse }
  | { status: 'unavailable'; data: null; reason: string };

const OUTCOME_LABEL: Record<string, string> = {
  counted: 'counted',
  deterministic: 'single run, not counted',
  experimental: 'experimental, not counted',
  not_reaching: 'too short',
  not_checked: 'not checked',
};

/** The start answer for the example: proposal or why not, the departure shift and what the forecast saw. */
export function ForecastPanel({ state, shiftMin, onShift, farOut = false }: { state: ForecastState; shiftMin: number; onShift: (min: number) => void; farOut?: boolean }) {
  const { tour, selection, stage, dispatch } = useSelection();
  const data = state.data;
  const verdict = data?.verdict ?? null;
  const zone = tour.timeZone;
  const set = (min: number) => onShift(Math.max(SHIFT_MIN, Math.min(SHIFT_MAX, min)));

  if (state.status === 'unavailable') {
    return (
      <section className="forecast" data-testid="forecast" data-status="unavailable" aria-label="Start check">
        <p className="forecast-answer">No start check: {state.reason}</p>
      </section>
    );
  }

  const independent = verdict?.weatherSnapshots?.filter((sample) => sample.stageId === stage.id && sample.windType === 'mean') ?? [];
  const rateLimited = verdict?.models.some((model) => model.reason?.includes('429'));
  const timed = verdict ? timedHazards(verdict) : [];
  const passages = new Map(verdict?.passages.map((p) => [p.hazardId, p]) ?? []);
  const shiftLabel = shiftMin === 0 ? 'planned' : `${shiftMin > 0 ? '+' : '−'}${Math.abs(shiftMin)} min`;

  return (
    <section
      className="forecast"
      data-testid="forecast"
      data-status={state.status}
      data-suggested={verdict?.suggested ?? undefined}
      aria-label="Start check"
      aria-busy={state.status === 'loading'}
    >
      <p className="forecast-answer" data-testid="forecast-answer" aria-live="polite">
        {verdict === null
          ? <><LoadingIndicator /> Loading start check …</>
          : verdict.suggested
            ? `Suggested start ${format.shortDate(verdict.departureAt, zone)} ${format.clock(verdict.departureAt, zone)}`
            : farOut
              ? 'Your date is beyond the forecast window.'
              : verdict.reasons.some(({ code }) => code === 'no_reaching_ensemble')
                ? rateLimited ? 'Open-Meteo has hit its rate limit. The start time cannot be checked right now.'
                  : 'Forecast data along the tour is missing for the start check.'
                : 'No start suggestion. See Models, gaps and source.'}
      </p>
      {state.status === 'loading' && verdict && <p className="forecast-meta" role="status"><LoadingIndicator /> Updating start check …</p>}
      {independent.map((sample) => (
        <p className="forecast-meta" key={sample.evidenceId}>
          MET Norway · km {format.km(sample.distanceM)} · {Math.round(sample.temperatureC)} °C · wind avg {Math.round(sample.windKmh)} km/h · {format.stamp(sample.at, zone)}
        </p>
      ))}
      {verdict?.weakest && (
        <p className="forecast-meta">
          Weakest ensemble {verdict.weakest.modelName}: {verdict.weakest.okRuns} of {verdict.weakest.runs} runs within limits. A share
          of runs, not a probability.
        </p>
      )}

      <details className="forecast-details">
        <summary>Start {format.clock(verdict?.departureAt ?? tour.stages[0]!.departureAt, zone)} · change</summary>
        <label className="forecast-slider">
          <span>
            Start {verdict ? format.clock(verdict.departureAt, zone) : '…'} <span className="forecast-shift-value">({shiftLabel})</span>
          </span>
          <input
            type="range"
            data-testid="departure-shift"
            min={SHIFT_MIN}
            max={SHIFT_MAX}
            step={SHIFT_STEP_MIN}
            value={shiftMin}
            aria-valuetext={`Start ${shiftLabel}`}
            onChange={(event) => set(Number(event.currentTarget.value))}
          />
        </label>
      </details>

      {timed.length > 0 && (
        <ul className="forecast-timed" aria-label="Time-bound hazards" data-testid="timed-hazards">
          {timed.map((hazard) => {
            const passage = passages.get(hazard.id);
            const stageIndex = tour.stages.findIndex((stage) => stage.id === hazard.stageId);
            return (
              <li key={hazard.id} data-severity={hazard.severity}>
                <button
                  type="button"
                  className="hazard-row"
                  aria-pressed={selection.hazardId === hazard.id}
                  data-testid={`timed-${hazard.id}`}
                  onClick={() => {
                    dispatch({ type: 'stage', stageId: hazard.stageId });
                    dispatch({ type: 'hazard', hazardId: hazard.id });
                  }}
                >
                  <span className="hazard-icon">
                    <SeverityIcon severity={hazard.severity} size={18} />
                  </span>
                  <span className="hazard-text">
                    <span className="hazard-label">{hazard.title}</span>
                    <span className="hazard-meta">
                      <span className="hazard-severity">{format.severityLabel[hazard.severity]}</span> · Stage {stageIndex + 1},{' '}
                      {format.kmRange(hazard.fromM, hazard.toM)}
                    </span>
                    {passage && (
                      <span className="hazard-meta" data-active={passage.active}>
                        Crossing {format.clock(passage.enterAt, zone)}–{format.clock(passage.exitAt, zone)}
                        {passage.active ? ', in the time window' : ', outside the time window'}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {verdict && (
        <details className="forecast-details">
          <summary>Models, gaps and source</summary>
          {!verdict.suggested && <ul>{verdict.reasons.map((reason) => <li key={reason.text}>{reason.text}</li>)}</ul>}
          <ul className="forecast-models" data-testid="forecast-models">
            {verdict.models.map((model) => {
              const source = model.product === 'ensemble' ? undefined : verdict.evidence.find((entry) => entry.id === model.evidenceId);
              return (
                <li key={model.evidenceId} data-outcome={model.outcome} data-testid={`forecast-model-${model.evidenceId}`}>
                  <strong>{model.modelName}</strong>{' '}
                  {model.okRuns !== null ? `${model.okRuns} of ${model.runs} runs` : model.product === 'ensemble' ? `${model.runs} runs` : '1 run'} · {OUTCOME_LABEL[model.outcome]}
                  {source && <> · {source.provider.name} · retrieved {format.stamp(source.checkedAt, zone)}</>}
                  {source && model.reason && <> · {model.reason}</>}
                </li>
              );
            })}
          </ul>
          {verdict.notChecked.length > 0 && (
            <ul className="unassessed-list" data-testid="forecast-gaps" aria-label="Not checked">
              {verdict.notChecked.map((gap) => (
                <li key={gap.label}>
                  <strong>Not checked · {gap.label}</strong>
                  <span>{gap.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      {data && (
        <p className="forecast-meta" data-testid="forecast-source">
          <strong>Source:</strong> Open-Meteo ensembles, SLF bulletin{verdict?.evidence.some((entry) => entry.provider.id === 'met-no') ? ', MET Norway' : ''}
          {verdict?.evidence.some((entry) => entry.provider.id === 'google-weather' && entry.status === 'ok') ? <>, <span data-testid="forecast-google">Google Weather API</span></> : ''} ·{' '}
          {data.source === 'recorded' && data.recordedAt
            ? `Recorded ${format.stamp(data.recordedAt, zone)}, not current`
            : `retrieved ${format.stamp(verdict?.evidence.find((e) => e.kind === 'weather')?.checkedAt ?? new Date().toISOString(), zone)}`}
          {data.fallbackReason && ` (${data.fallbackReason})`}
        </p>
      )}
    </section>
  );
}
