// The part of the tour an answer is about, drawn over a route map: the
// stretch ahead or back, saved hazards on it, ways down and named places.
import { colors, type ThemeName } from '@wander/theme';
import type { FilterSpecification, LayerSpecification } from 'maplibre-gl';
import type { LngLat } from '../tour/model.ts';

export type FocusKind = 'ahead' | 'back' | 'caution' | 'hazard' | 'exit' | 'pin' | 'here';

export interface FocusFeature {
  type: 'Feature';
  properties: { kind: FocusKind; label?: string };
  geometry: { type: 'LineString'; coordinates: LngLat[] } | { type: 'Point'; coordinates: LngLat };
}

export interface MapFocus {
  data: { type: 'FeatureCollection'; features: FocusFeature[] };
  /** What the camera shows; one point eases there, none keeps the view. */
  frame: LngLat[];
}

export const NO_FOCUS: MapFocus['data'] = { type: 'FeatureCollection', features: [] };

/** Focus layers on top of the route; they read the `focus` source. */
export function focusLayers(theme: ThemeName): LayerSpecification[] {
  const c = colors[theme];
  const kind = (value: FocusKind) => ['==', ['get', 'kind'], value] as unknown as FilterSpecification;
  const width = (w: number) => ['interpolate', ['linear'], ['zoom'], 10, w * 0.6, 15, w * 1.2] as unknown as number;
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  return [
    { id: 'focus-back', type: 'line', source: 'focus', filter: kind('back'), layout: round, paint: { 'line-color': c.route, 'line-opacity': 0.5, 'line-width': width(5) } },
    { id: 'focus-ahead', type: 'line', source: 'focus', filter: kind('ahead'), layout: round, paint: { 'line-color': c.route, 'line-width': width(6) } },
    { id: 'focus-caution', type: 'line', source: 'focus', filter: kind('caution'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.caution, 'line-width': width(8) } },
    { id: 'focus-hazard', type: 'line', source: 'focus', filter: kind('hazard'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.hazard, 'line-width': width(8) } },
    { id: 'focus-exit', type: 'line', source: 'focus', filter: kind('exit'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.caution, 'line-width': width(4), 'line-dasharray': [1.2, 1.4] } },
    { id: 'focus-pin', type: 'circle', source: 'focus', filter: kind('pin'), paint: { 'circle-radius': 8, 'circle-color': c.caution, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } },
    { id: 'focus-pin-label', type: 'symbol', source: 'focus', filter: kind('pin'), layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': c.textPrimary, 'text-halo-color': c.inspector, 'text-halo-width': 1.5 } },
    { id: 'focus-here-halo', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 16, 'circle-color': c.route, 'circle-opacity': 0.2 } },
    { id: 'focus-here', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 7, 'circle-color': c.route, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2.5 } },
  ];
}

export function bounds(points: LngLat[]): [[number, number], [number, number]] {
  const lng = points.map((p) => p[0]);
  const lat = points.map((p) => p[1]);
  return [
    [Math.min(...lng), Math.min(...lat)],
    [Math.max(...lng), Math.max(...lat)],
  ];
}
