import type { ProvisionalTour } from '../offline/provisional-tour.ts';
import { positionAt, stageSpans, totalDistanceM } from '../offline/tour-geometry.ts';
import { formatClock, formatKm, formatMetres, zoneAbbreviation } from './format.ts';

const WIDTH = 600;
const HEIGHT = 170;
const PAD = { top: 14, right: 8, bottom: 22, left: 8 };

interface Props {
  tour: ProvisionalTour;
  distanceM: number;
  onDistance: (distanceM: number) => void;
}

/** Elevation over distance for the whole tour, with stage breaks, hazard intervals and a scrubber. */
export function Profile({ tour, distanceM, onDistance }: Props) {
  const spans = stageSpans(tour);
  const total = totalDistanceM(tour);
  const samples = spans.flatMap((span) => span.stage.profile.map((sample) => ({ d: span.offsetM + sample.distanceM, h: sample.elevationM })));
  const low = Math.min(...samples.map((sample) => sample.h));
  const high = Math.max(...samples.map((sample) => sample.h));
  const x = (d: number) => PAD.left + (d / total) * (WIDTH - PAD.left - PAD.right);
  const y = (h: number) => HEIGHT - PAD.bottom - ((h - low) / (high - low || 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const line = samples.map((sample, i) => `${i === 0 ? 'M' : 'L'}${x(sample.d).toFixed(1)},${y(sample.h).toFixed(1)}`).join(' ');
  const area = `${line} L${x(total).toFixed(1)},${HEIGHT - PAD.bottom} L${x(0).toFixed(1)},${HEIGHT - PAD.bottom} Z`;

  const position = positionAt(tour, distanceM);
  const zone = zoneAbbreviation(position.at, tour.timeZone);
  const readout = `${formatKm(distanceM)} · ${position.elevationM === undefined ? 'Höhe unbekannt' : formatMetres(position.elevationM)} · ca. ${formatClock(position.at, tour.timeZone)} ${zone} · ${position.stage.name}`;

  return (
    <div className="profile" data-testid="profile">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`Höhenprofil, ${formatMetres(low)} bis ${formatMetres(high)} über ${formatKm(total)}`}>
        <path d={area} className="profile__area" />
        {spans.flatMap((span) =>
          span.stage.hazards.map((hazard) => (
            <g key={hazard.id} className={`profile__hazard profile__hazard--${hazard.severity}`}>
              <rect x={x(span.offsetM + hazard.fromM)} y={PAD.top} width={x(span.offsetM + hazard.toM) - x(span.offsetM + hazard.fromM)} height={HEIGHT - PAD.top - PAD.bottom} />
              <text x={x(span.offsetM + (hazard.fromM + hazard.toM) / 2)} y={PAD.top + 12} textAnchor="middle">
                ⚠
              </text>
            </g>
          )),
        )}
        <path d={line} className="profile__line" />
        {spans.slice(1).map((span) => (
          <line key={span.stage.id} x1={x(span.offsetM)} x2={x(span.offsetM)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="profile__break" />
        ))}
        <line x1={x(distanceM)} x2={x(distanceM)} y1={PAD.top - 6} y2={HEIGHT - PAD.bottom} className="profile__cursor" />
        <text x={PAD.left} y={HEIGHT - 6} className="profile__axis">
          0 km · {formatMetres(samples[0]!.h)}
        </text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 6} textAnchor="end" className="profile__axis">
          {formatKm(total)} · {formatMetres(samples.at(-1)!.h)}
        </text>
      </svg>
      <input
        type="range"
        min={0}
        max={total}
        step={10}
        value={distanceM}
        onChange={(event) => onDistance(Number(event.target.value))}
        aria-label="Position auf der Route"
        aria-valuetext={readout}
        data-testid="profile-scrubber"
      />
      <p className="profile__readout" aria-live="polite" data-testid="profile-readout">
        {readout}
      </p>
    </div>
  );
}
