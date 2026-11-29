import { SeverityIcon } from '../ui/icons.tsx';
import { POI_LABEL, POI_PRIORITY } from '../ui/poi.tsx';
import type { AnnotationState } from './annotations.ts';
import './annotations.css';

const km = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const kmRange = (fromM: number, toM: number) => `km ${km.format(fromM / 1000)}–${km.format(toM / 1000)}`;

/**
 * The text form of what the planner map marks on the selected variant: its
 * hazard stretches and a count of places. The map itself is an image; this
 * note is what a screen reader gets, and it says plainly when nothing was checked.
 */
export function PlanAnnotationNote({ state }: { state: AnnotationState }) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') {
    return (
      <aside className="plan-annotation" role="status" data-testid="plan-annotation" data-status="loading">
        Checking terrain and places along this option …
      </aside>
    );
  }
  if (state.status === 'unavailable') {
    return (
      <aside className="plan-annotation" role="status" data-testid="plan-annotation" data-status="unavailable">
        <strong>Terrain not checked.</strong> The check was unreachable ({state.reason}). Hazards are missing from this map.
      </aside>
    );
  }
  const { hazards, pois, unchecked } = state.annotation;
  const kinds = [...new Set(pois.map((poi) => poi.kind))].sort((a, b) => POI_PRIORITY[a] - POI_PRIORITY[b]).slice(0, 4);
  return (
    <aside className="plan-annotation" aria-label="Hazards and places of the selected option" data-testid="plan-annotation" data-status="ready">
      <p className="plan-annotation-head">
        <strong>{hazards.length === 0 ? 'No hazards found' : `${hazards.length} ${hazards.length === 1 ? 'hazard' : 'hazards'}`}</strong>
        {' · '}
        {pois.length} {pois.length === 1 ? 'place' : 'places'} along the route
      </p>
      {hazards.length > 0 && (
        <ol className="plan-annotation-list">
          {hazards.slice(0, 5).map((hazard) => (
            <li key={`${hazard.fromM}-${hazard.title}`} data-severity={hazard.severity}>
              <SeverityIcon severity={hazard.severity} size={14} />
              <span>
                {hazard.title} <span className="plan-annotation-km">{kmRange(hazard.fromM, hazard.toM)}</span>
              </span>
            </li>
          ))}
          {hazards.length > 5 && <li className="plan-annotation-more">and {hazards.length - 5} more</li>}
        </ol>
      )}
      {kinds.length > 0 && <p className="plan-annotation-meta">Including: {kinds.map((kind) => POI_LABEL[kind]).join(', ')}</p>}
      {unchecked.map((note) => (
        <p key={note} className="plan-annotation-gap">
          {note}
        </p>
      ))}
      {hazards.length === 0 && unchecked.length === 0 && (
        <p className="plan-annotation-meta">Based on the map and elevation model; this says nothing about conditions on the ground.</p>
      )}
    </aside>
  );
}
