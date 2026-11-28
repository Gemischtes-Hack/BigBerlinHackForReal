import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Slider } from 'radix-ui';
import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { assignLanes, momentAt } from '../tour/geometry.ts';
import { poiTitle } from '../ui/poi.tsx';
import { PauseIcon, PlayIcon } from '../ui/icons.tsx';
import { Readout } from './Readout.tsx';

const LANE_HEIGHT = 7;
const LANE_GAP = 3;
/** Arrow keys move the place by this many metres, page keys by ten times as much. */
const STEP_M = 50;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function ElevationProfile({ chartHeight: CHART_HEIGHT }: { chartHeight: number }) {
  const { tour, stage, selection, moment, dispatch } = useSelection();
  const [plotRef, width] = useWidth();

  const { low, high, lanes, laneCount } = useMemo(() => {
    const elevations = stage.profile.map((s) => s.elevationM);
    const lanes = assignLanes(stage.hazards);
    return {
      low: Math.min(...elevations),
      high: Math.max(...elevations),
      lanes,
      laneCount: Math.max(0, ...lanes.values()) + (lanes.size > 0 ? 1 : 0),
    };
  }, [stage]);

  const x = (distanceM: number) => (distanceM / stage.distanceM) * width;
  const span = Math.max(high - low, 1);
  const y = (elevationM: number) => 6 + (1 - (elevationM - low) / span) * (CHART_HEIGHT - 12);

  const outline = stage.profile.map((s, i) => `${i === 0 ? 'M' : 'L'}${x(s.distanceM).toFixed(1)} ${y(s.elevationM).toFixed(1)}`).join('');
  const area = `${outline}L${width.toFixed(1)} ${CHART_HEIGHT}L0 ${CHART_HEIGHT}Z`;
  const bandHeight = laneCount * (LANE_HEIGHT + LANE_GAP);
  const selectedHazard = stage.hazards.find((h) => h.id === selection.hazardId) ?? null;
  // Whole kilometres, leaving room for the stage length at the right end.
  const ticks = Array.from({ length: Math.floor(stage.distanceM / 1000) + 1 }, (_, i) => i * 1000).filter(
    (tick) => stage.distanceM - tick > stage.distanceM * 0.08,
  );

  const valueText = moment
    ? [
        format.kmPoint(moment.distanceM),
        `${format.clock(moment.at, tour.timeZone)} Uhr Ortszeit`,
        format.metres(moment.elevationM),
        moment.weather.values ? format.temperature(moment.weather.values.temperatureC) : `Wetter ${format.NOT_CHECKED}`,
        ...moment.hazards.map((h) => h.title),
      ].join(', ')
    : 'Keine Stelle gewählt';

  return (
    <section className="profile" aria-label="Höhenprofil" data-testid="profile">
      <div className="profile-head">
        <h3>
          Höhenprofil <span className="profile-range">· {format.metres(low)} bis {format.metres(high)}</span>
        </h3>
        <button
          type="button"
          className="icon-button play-button"
          aria-pressed={selection.playing}
          aria-label={selection.playing ? 'Wiedergabe anhalten' : 'Etappe abspielen'}
          data-testid="playback"
          onClick={() => dispatch({ type: selection.playing ? 'pause' : 'play' })}
        >
          {selection.playing ? <PauseIcon /> : <PlayIcon />}
        </button>
      </div>

      <div className="profile-readout">
        {moment ? (
          <Readout tour={tour} moment={moment} view="profile" selectedHazardId={selection.hazardId} />
        ) : (
          <p className="profile-hint">Profil ziehen oder Route antippen: Ort, Ortszeit, Wetter und Hinweise erscheinen hier und auf der Karte.</p>
        )}
      </div>

      <div className="profile-plot" ref={plotRef}>
        <svg width={width} height={CHART_HEIGHT + bandHeight + LANE_GAP} aria-hidden="true" focusable="false">
          {width > 0 && (
            <>
              <path className="profile-area" d={area} />
              {selectedHazard && (
                <rect
                  className="profile-selected"
                  data-severity={selectedHazard.severity}
                  data-testid="profile-selected-interval"
                  data-from={selectedHazard.fromM}
                  data-to={selectedHazard.toM}
                  x={x(selectedHazard.fromM)}
                  width={Math.max(2, x(selectedHazard.toM) - x(selectedHazard.fromM))}
                  y={0}
                  height={CHART_HEIGHT}
                />
              )}
              <path className="profile-line" d={outline} />
              {stage.hazards.map((hazard) => (
                <rect
                  key={hazard.id}
                  className="profile-interval"
                  data-severity={hazard.severity}
                  data-selected={hazard.id === selection.hazardId || undefined}
                  x={x(hazard.fromM)}
                  width={Math.max(2, x(hazard.toM) - x(hazard.fromM))}
                  y={CHART_HEIGHT + LANE_GAP + (lanes.get(hazard.id) ?? 0) * (LANE_HEIGHT + LANE_GAP)}
                  height={LANE_HEIGHT}
                  rx={LANE_HEIGHT / 2}
                  onClick={() => dispatch({ type: 'hazard', hazardId: hazard.id })}
                />
              ))}
              {stage.pois.map((poi) => (
                <circle
                  key={poi.id}
                  className="profile-poi"
                  data-kind={poi.kind}
                  data-selected={poi.id === selection.poiId || undefined}
                  cx={x(poi.distanceM)}
                  cy={y(momentAt(stage, poi.distanceM).elevationM)}
                  r={poi.id === selection.poiId ? 4.5 : 2.5}
                  onClick={() => dispatch({ type: 'poi', poiId: poi.id })}
                >
                  <title>{poiTitle(poi)}</title>
                </circle>
              ))}
              {moment && <circle className="profile-dot" cx={x(moment.distanceM)} cy={y(moment.elevationM)} r={4.5} />}
            </>
          )}
        </svg>

        <Slider.Root
          className="profile-slider"
          style={{ height: CHART_HEIGHT }}
          min={0}
          max={stage.distanceM}
          // One-metre resolution, so the pointer and End reach the exact end of any stage length.
          step={1}
          onKeyDown={(event) => {
            const steps: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
            const step = steps[event.key];
            if (step === undefined) return;
            // Handled here instead of by the slider, whose own arrow step would be a single metre.
            event.preventDefault();
            dispatch({ type: 'scrub', distanceM: (selection.distanceM ?? 0) + step * STEP_M });
          }}
          value={[selection.distanceM ?? 0]}
          onValueChange={([distanceM]) => {
            if (distanceM !== undefined) dispatch({ type: 'scrub', distanceM });
          }}
        >
          <Slider.Track className="profile-slider-track" />
          <Slider.Thumb
            className="profile-cursor"
            style={{ height: CHART_HEIGHT }}
            data-idle={moment ? undefined : ''}
            data-testid="profile-cursor"
            aria-label="Stelle auf der Etappe"
            aria-valuetext={valueText}
          />
        </Slider.Root>
      </div>

      <ol className="profile-axis" aria-hidden="true">
        {ticks.map((tick) => (
          <li key={tick} style={{ left: `${(tick / stage.distanceM) * 100}%` }}>
            {tick / 1000}
          </li>
        ))}
        <li className="profile-axis-end">{format.km(stage.distanceM)} km</li>
      </ol>
    </section>
  );
}
