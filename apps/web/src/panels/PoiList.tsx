import { useSelection } from '../state/SelectionProvider.tsx';
import { evidenceFor } from '../tour/model.ts';
import * as format from '../tour/format.ts';
import { ChevronIcon } from '../ui/icons.tsx';
import { POI_LABEL, PoiIcon, offRouteText, poiKm, poiTitle } from '../ui/poi.tsx';

/**
 * Places along the stage in the order the hiker passes them. Collapsible, so
 * hazards stay first; a row selects the place on map and profile. It is also
 * the way to reach places the map hides where markers would overlap.
 */
export function PoiList() {
  const { tour, stage, selection, dispatch } = useSelection();
  const source = Object.values(tour.evidence).find((evidence) => evidence.kind === 'place' && evidence.id === 'places-osm') ?? null;
  if (stage.pois.length === 0) {
    if (!source) return null;
    if (source.statusNow !== 'ok') return (
      <details className="forecast-details">
        <summary>Orte entlang der Route derzeit nicht geprüft</summary>
        <p className="empty-note" data-testid="no-pois">{source.detail ?? format.NOT_CHECKED}</p>
      </details>
    );
    return (
      <p className="empty-note" data-testid="no-pois">
        Entlang der Route: keine Orte im Umkreis der Route kartiert.
      </p>
    );
  }
  const first = stage.pois[0]!;
  const evidence = evidenceFor(tour, first.evidenceId);
  return (
    <details className="poi-list" data-testid="poi-list">
      <summary>
        <ChevronIcon direction="right" size={16} className="poi-list-chevron" />
        <span>Entlang der Route</span>
        <span className="poi-list-count">{stage.pois.length}</span>
      </summary>
      <ol aria-label="Orte entlang der Etappe">
        {stage.pois.map((poi) => (
          <li key={poi.id}>
            <button
              type="button"
              className="poi-row"
              aria-pressed={selection.poiId === poi.id}
              data-testid={`poi-${poi.id}`}
              onClick={() => dispatch({ type: 'poi', poiId: poi.id })}
            >
              <span className="poi-row-km">{poiKm(poi.distanceM).replace('km ', '')}</span>
              <PoiIcon kind={poi.kind} size={16} className="poi-row-icon" />
              <span className="poi-row-text">
                <span className="poi-row-title">{poiTitle(poi)}</span>
                <span className="poi-row-meta">
                  {poi.name ? `${POI_LABEL[poi.kind]} · ` : ''}
                  {poi.elevationM !== null ? `${format.metres(poi.elevationM)} · ` : ''}
                  {offRouteText(poi.offRouteM)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {evidence && <p className="poi-list-source">Quelle: {format.evidenceLine(evidence, tour.timeZone)}. Öffnungszeiten und Bewirtung nicht geprüft.</p>}
    </details>
  );
}
