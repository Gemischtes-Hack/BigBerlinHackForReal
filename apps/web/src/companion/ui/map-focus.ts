// What the answer talks about, as the focus the shared route map draws.
import type { Tour } from '@wander/contracts';
import type { AnswerFocus } from '@wander/offline/companion';
import type { FocusFeature, FocusKind, MapFocus } from '../../map/focus.ts';
import type { LngLat } from '../../tour/model.ts';

type Position = AnswerFocus['here']['position'];

const at = (position: Position): LngLat => [position[0], position[1]];

function line(coordinates: Position[], kind: FocusKind, label?: string): FocusFeature {
  return { type: 'Feature', properties: { kind, ...(label ? { label } : {}) }, geometry: { type: 'LineString', coordinates: coordinates.map(at) } };
}

function point(position: Position, kind: FocusKind, label?: string): FocusFeature {
  return { type: 'Feature', properties: { kind, ...(label ? { label } : {}) }, geometry: { type: 'Point', coordinates: at(position) } };
}

/** The answer's part of the tour, or the whole route when it names none. */
function frame(focus: AnswerFocus, route: Position[]): Position[] {
  const parts: Position[] = [];
  if (focus.pins.length) parts.push(focus.here.position, ...focus.pins.map((pin) => pin.position));
  else if (focus.exits.length) parts.push(...focus.exits.flatMap((exit) => exit.coordinates), focus.here.position);
  else if (focus.hazards.length) parts.push(...focus.hazards.flatMap((hazard) => hazard.coordinates), focus.here.position);
  else for (const stretch of focus.stretches) parts.push(...stretch.coordinates);
  return parts.length > 1 ? parts : route;
}

export function mapFocus(focus: AnswerFocus | null, tour: Tour | null): MapFocus | null {
  if (!focus) return null;
  const route = tour ? tour.stages.flatMap((stage) => stage.geometry.coordinates as Position[]) : [];
  return {
    data: {
      type: 'FeatureCollection',
      features: [
        ...focus.stretches.filter((s) => s.coordinates.length > 1).map((s) => line(s.coordinates, s.kind)),
        ...focus.exits.filter((e) => e.coordinates.length > 1).map((e) => line(e.coordinates, 'exit', e.label)),
        ...focus.hazards.filter((h) => h.coordinates.length > 1).map((h) => line(h.coordinates, h.severity, h.title)),
        ...focus.pins.map((pin) => point(pin.position, 'pin', pin.label)),
        point(focus.here.position, 'here'),
      ],
    },
    frame: frame(focus, route).map(at),
  };
}
