import type { Tour } from '@wander/contracts';

import { locate, stageOffsets, totalDistanceM } from '../tour-distance.ts';
import { formatClock, formatKm, formatMetres, formatNumber, zoneAbbreviation } from './format.ts';
import { POI_LABEL, poiTitle } from '../../ui/poi.tsx';

const WIDTH = 600;
const HEIGHT = 170;
const PAD = { top: 14, right: 8, bottom: 22, left: 8 };

interface Props {
  tour: Tour;
  /** Metres from the start of the tour. */
  distanceM: number;
  onDistance: (distanceM: number) => void;
}

/**
 * PLACEHOLDER elevation profile: elevation over distance for the whole tour, with
 * stage breaks, hazard stretches and a scrubber. The map workspace (lane A)
 * owns the profile; its component replaces this one.
 */
export function Profile({ tour, distanceM, onDistance }: Props) {
  const offsets = stageOffsets(tour);
  const offsetOf = new Map(offsets.map(({ stage, offsetM }) => [stage.id, offsetM]));
  const total = totalDistanceM(tour);
  const samples = offsets.flatMap(({ stage, offsetM }) => stage.profile.map((sample) => ({ d: offsetM + sample.distanceM, h: sample.elevationM })));
  const low = Math.min(...samples.map((sample) => sample.h));
  const high = Math.max(...samples.map((sample) => sample.h));
  const x = (d: number) => PAD.left + (d / total) * (WIDTH - PAD.left - PAD.right);
  const y = (h: number) => HEIGHT - PAD.bottom - ((h - low) / (high - low || 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const line = samples.map((sample, i) => `${i === 0 ? 'M' : 'L'}${x(sample.d).toFixed(1)},${y(sample.h).toFixed(1)}`).join(' ');
  const area = `${line} L${x(total).toFixed(1)},${HEIGHT - PAD.bottom} L${x(0).toFixed(1)},${HEIGHT - PAD.bottom} Z`;

  const here = locate(tour, distanceM);
  const nearPoi = (tour.pois ?? []).find((poi) => Math.abs((offsetOf.get(poi.stageId) ?? 0) + poi.distanceM - distanceM) <= 150);
  const weather = here.sample.weather.values;
  const place = `${formatKm(distanceM)} · ${formatMetres(here.elevationM)} · approx. ${formatClock(here.at, tour.timeZone)} ${zoneAbbreviation(here.at, tour.timeZone)} · ${here.stage.name}`;
  const conditions = weather
    ? `${formatNumber(weather.temperatureC)} °C · Wind ${formatNumber(weather.windSpeedKmh)} km/h${weather.windGustKmh === null ? '' : `, gusts ${formatNumber(weather.windGustKmh)} km/h`} · precipitation ${formatNumber(weather.precipitationMmPerH)} mm/h`
    : 'Weather not checked at this point';

  return (
    <div className="offline-profile" data-testid="profile">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Elevation profile, ${formatMetres(low)} to ${formatMetres(high)} over ${formatKm(total)}`}>
        <path d={area} className="offline-profile__area" />
        {tour.hazards.map((hazard) => {
          const offsetM = offsetOf.get(hazard.stageId) ?? 0;
          return (
            <g key={hazard.id} className={`offline-profile__hazard offline-profile__hazard--${hazard.severity}`}>
              <rect x={x(offsetM + hazard.fromM)} y={PAD.top} width={x(offsetM + hazard.toM) - x(offsetM + hazard.fromM)} height={HEIGHT - PAD.top - PAD.bottom} />
              <text x={x(offsetM + (hazard.fromM + hazard.toM) / 2)} y={PAD.top + 12} textAnchor="middle">
                ⚠
              </text>
            </g>
          );
        })}
        <path d={line} className="offline-profile__line" />
        {(tour.pois ?? []).map((poi) => {
          const d = (offsetOf.get(poi.stageId) ?? 0) + poi.distanceM;
          return (
            <g key={poi.id} className="offline-profile__poi" data-kind={poi.kind}>
              <line x1={x(d)} x2={x(d)} y1={HEIGHT - PAD.bottom - 6} y2={HEIGHT - PAD.bottom} />
              <circle cx={x(d)} cy={HEIGHT - PAD.bottom - 8} r={2.6}>
                <title>
                  {poiTitle(poi)}
                  {poi.name ? ` (${POI_LABEL[poi.kind]})` : ''}
                </title>
              </circle>
            </g>
          );
        })}
        {offsets.slice(1).map(({ stage, offsetM }) => (
          <line key={stage.id} x1={x(offsetM)} x2={x(offsetM)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="offline-profile__break" />
        ))}
        <line x1={x(distanceM)} x2={x(distanceM)} y1={PAD.top - 6} y2={HEIGHT - PAD.bottom} className="offline-profile__cursor" />
        <text x={PAD.left} y={HEIGHT - 6} className="offline-profile__axis">
          0 km · {formatMetres(samples[0]!.h)}
        </text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end" className="offline-profile__axis">
          {formatKm(total)} · {formatMetres(samples.at(-1)!.h)}
        </text>
      </svg>
      <input
        type="range"
        min={0}
        max={Math.round(total)}
        step={10}
        value={distanceM}
        onChange={(event) => onDistance(Number(event.target.value))}
        aria-label="Position on the route"
        aria-valuetext={`${place}. ${conditions}${nearPoi ? `. Here: ${poiTitle(nearPoi)}` : ''}`}
        data-testid="profile-scrubber"
      />
      <p className="offline-profile__readout" aria-live="polite" data-testid="profile-readout">
        {place}
        <br />
        {conditions}
        {nearPoi ? (
          <>
            <br />
            <span data-testid="profile-poi">Here: {poiTitle(nearPoi)}{nearPoi.name ? ` (${POI_LABEL[nearPoi.kind]})` : ''}</span>
          </>
        ) : null}
      </p>
    </div>
  );
}
