import type { SeasonalOutlook } from '@wander/forecast';

export function SeasonalCard({ data }: { data: SeasonalOutlook }) {
  return <details className="forecast-details" open>
    <summary>Seasonal values from historical weather data</summary>
    <p>ERA5 · {data.reference.from.slice(0, 4)}–{data.reference.until.slice(0, 4)} · {data.windowDays} days around the trip date. The grid of about {data.resolutionKm} km captures local differences in the mountains only roughly.</p>
    <ol>
      {data.stages.map(({ id, date, elevationM, summary }, index) => <li key={id}>
        <strong>Stage {index + 1} · {date.split('-').reverse().join('/')} · about {elevationM} m</strong>
        {summary ? <p>Typical range {summary.typicalLowC} to {summary.typicalHighC} °C. Rain of 1 mm or more on {summary.wetDayPercent} % of days
          {summary.snowfallDayPercent !== null ? `, new snow of 1 cm or more on ${summary.snowfallDayPercent} %` : ''}. Based on {summary.sampleDays} days.</p>
          : <p>Too little historical data for this stage.</p>}
      </li>)}
    </ol>
    <p>These values help with preparation. Specific hazards and start times need a dated forecast.</p>
  </details>;
}
