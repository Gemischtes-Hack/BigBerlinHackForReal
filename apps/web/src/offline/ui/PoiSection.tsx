import type { Tour } from '@wander/contracts';

import { POI_LABEL, PoiIcon, offRouteText, poiFacts, poiKm, poiTitle, poiWebsite } from '../../ui/poi.tsx';
import { stageOffsets } from '../tour-distance.ts';

/**
 * Places stored with the tour, per stage in the order the hiker passes them.
 * They come from tour.json, so they show without network. A row moves the
 * profile cursor to the place.
 */
export function PoiSection({ tour, onDistance }: { tour: Tour; onDistance: (distanceM: number) => void }) {
  const pois = tour.pois;
  const source = tour.evidence.find((entry) => entry.kind === 'place' && entry.id === 'places-osm');
  if (pois === undefined && !source) return null;
  const offsets = new Map(stageOffsets(tour).map(({ stage, offsetM }) => [stage.id, offsetM]));
  return (
    <section aria-labelledby="pois-heading" data-testid="pois">
      <h3 id="pois-heading">Entlang der Route</h3>
      {pois === undefined || pois.length === 0 ? (
        <p className="card">
          {source && source.status !== 'ok' ? (
            <>
              <span className="tag tag--caution">nicht geprüft</span> {source.detail}
            </>
          ) : (
            'Mit dieser Tour sind keine Orte gespeichert.'
          )}
        </p>
      ) : (
        <>
          {tour.stages.map((stage, index) => {
            const here = pois.filter((poi) => poi.stageId === stage.id);
            if (here.length === 0) return null;
            return (
              <div key={stage.id} className="card offline-pois">
                {tour.stages.length > 1 ? (
                  <p className="meta">
                    Etappe {index + 1}: {stage.name}
                  </p>
                ) : null}
                <ol className="offline-pois__list">
                  {here.map((poi) => {
                    const website = poiWebsite(poi);
                    return (
                      <li key={poi.id} data-testid={`offline-poi-${poi.id}`} data-kind={poi.kind}>
                        <button type="button" className="offline-pois__row" onClick={() => onDistance((offsets.get(stage.id) ?? 0) + poi.distanceM)}>
                          <span className="offline-pois__km">{poiKm(poi.distanceM)}</span>
                          <PoiIcon kind={poi.kind} size={18} />
                          <span>
                            <strong>{poiTitle(poi)}</strong>
                            <span className="meta">
                              {' '}
                              {[...poiFacts(poi), offRouteText(poi.offRouteM)].join(' · ')}
                            </span>
                          </span>
                        </button>
                        {website ? (
                          <a className="offline-pois__link" href={website} target="_blank" rel="noreferrer noopener" aria-label={`Website ${poiTitle(poi)}`}>
                            Website
                          </a>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
          <p className="meta">
            {Object.entries(countByKind(pois))
              .map(([kind, count]) => `${count} × ${POI_LABEL[kind as keyof typeof POI_LABEL]}`)
              .join(', ')}
            . Quelle: OpenStreetMap, gespeichert mit der Tour; Öffnungszeiten und Bewirtung nicht geprüft.
          </p>
        </>
      )}
    </section>
  );
}

function countByKind(pois: NonNullable<Tour['pois']>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const poi of pois) counts[poi.kind] = (counts[poi.kind] ?? 0) + 1;
  return counts;
}
