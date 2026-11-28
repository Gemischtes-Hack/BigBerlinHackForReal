import type { SeasonalOutlook } from '@wander/forecast';

export function SeasonalCard({ data }: { data: SeasonalOutlook }) {
  return <details className="forecast-details" open>
    <summary>Saisonwerte aus historischen Wetterdaten</summary>
    <p>ERA5 · {data.reference.from.slice(0, 4)}–{data.reference.until.slice(0, 4)} · {data.windowDays} Tage um den Reisetermin. Die Rasterweite von rund {data.resolutionKm} km erfasst örtliche Unterschiede im Gebirge nur begrenzt.</p>
    <ol>
      {data.stages.map(({ id, date, elevationM, summary }, index) => <li key={id}>
        <strong>Etappe {index + 1} · {date.split('-').reverse().join('.')} · rund {elevationM} m</strong>
        {summary ? <p>Typische Spanne {summary.typicalLowC} bis {summary.typicalHighC} °C. Regen ab 1 mm an {summary.wetDayPercent} % der Tage
          {summary.snowfallDayPercent !== null ? `, Neuschnee ab 1 cm an ${summary.snowfallDayPercent} %` : ''}. Basis: {summary.sampleDays} Tage.</p>
          : <p>Für diese Etappe stehen zu wenige historische Werte zur Verfügung.</p>}
      </li>)}
    </ol>
    <p>Die Werte helfen bei der Vorbereitung. Konkrete Gefahren und Startzeiten brauchen eine datierte Vorhersage.</p>
  </details>;
}
