import type { Tour } from '@wander/contracts';

import { locate, stageOffsets, totalDistanceM } from '../tour-distance.ts';
import { formatClock, formatKm, formatMetres, formatNumber, zoneAbbreviation } from './format.ts';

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
  const weather = here.sample.weather.values;
  const place = `${formatKm(distanceM)} · ${formatMetres(here.elevationM)} · ca. ${formatClock(here.at, tour.timeZone)} ${zoneAbbreviation(here.at, tour.timeZone)} · ${here.stage.name}`;
  const conditions = weather
    ? `${formatNumber(weather.temperatureC)} °C · Wind ${formatNumber(weather.windSpeedKmh)} km/h${weather.windGustKmh === null ? '' : `, Böen ${formatNumber(weather.windGustKmh)} km/h`} · Niederschlag ${formatNumber(weather.precipitationMmPerH)} mm/h`
    : 'Wetter an dieser Stelle nicht geprüft';

  return (
    <div className="offline-profile" data-testid="profile">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Höhenprofil, ${formatMetres(low)} bis ${formatMetres(high)} über ${formatKm(total)}`}>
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
        aria-label="Position auf der Route"
        aria-valuetext={`${place}. ${conditions}`}
        data-testid="profile-scrubber"
      />
      <p className="offline-profile__readout" aria-live="polite" data-testid="profile-readout">
        {place}
        <br />
        {conditions}
      </p>
    </div>
  );
}
