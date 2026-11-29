// The part of the tour an answer is about, drawn over a route map: the
// stretch ahead or back, saved hazards on it, ways down and named places.
import { colors, type ThemeName } from '@wander/theme';
import type { FilterSpecification, GeoJSONSourceSpecification, LayerSpecification, Map as MapLibre, PaddingOptions, StyleSpecification } from 'maplibre-gl';
import { useSyncExternalStore } from 'react';
import type { LngLat } from '../tour/model.ts';
import type { Insets } from './surface.ts';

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
  /** Space a panel over the map covers (the ask panel); the frame stays clear of it. */
  cover?: Partial<Insets>;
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
    // saved hazard stretches, only in answers about them: a faint band in the danger colour with a thin
    // edge, under the route, so the terrain and the names around stay readable
    { id: 'focus-caution', type: 'line', source: 'focus', filter: kind('caution'), layout: round, paint: { 'line-color': c.caution, 'line-opacity': 0.2, 'line-width': width(18) } },
    { id: 'focus-hazard', type: 'line', source: 'focus', filter: kind('hazard'), layout: round, paint: { 'line-color': c.hazard, 'line-opacity': 0.2, 'line-width': width(18) } },
    { id: 'focus-caution-edge', type: 'line', source: 'focus', filter: kind('caution'), layout: round, paint: { 'line-color': c.caution, 'line-width': width(1.5), 'line-gap-width': width(14) } },
    { id: 'focus-hazard-edge', type: 'line', source: 'focus', filter: kind('hazard'), layout: round, paint: { 'line-color': c.hazard, 'line-width': width(1.5), 'line-gap-width': width(14) } },
    // a light casing sets the stretch an answer is about apart from the route drawn under it
    { id: 'focus-ahead-casing', type: 'line', source: 'focus', filter: kind('ahead'), layout: round, paint: { 'line-color': c.inspector, 'line-width': width(11) } },
    { id: 'focus-ahead', type: 'line', source: 'focus', filter: kind('ahead'), layout: round, paint: { 'line-color': c.route, 'line-width': width(6) } },
    { id: 'focus-exit', type: 'line', source: 'focus', filter: kind('exit'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.caution, 'line-width': width(4), 'line-dasharray': [1.2, 1.4] } },
    { id: 'focus-pin', type: 'circle', source: 'focus', filter: kind('pin'), paint: { 'circle-radius': 8, 'circle-color': c.caution, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } },
    { id: 'focus-pin-label', type: 'symbol', source: 'focus', filter: kind('pin'), layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': c.textPrimary, 'text-halo-color': c.inspector, 'text-halo-width': 1.5 } },
    { id: 'focus-here-halo', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 16, 'circle-color': c.route, 'circle-opacity': 0.2 } },
    { id: 'focus-here', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 7, 'circle-color': c.route, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2.5 } },
  ];
}

/**
 * An answer's frame never goes below z11: up to z10 OpenTopoMap tints the ground by height, so above
 * ~2400 m the Alps turn an opaque red-brown and names and terrain cannot be read. A frame too big for
 * z11 keeps its centre. Above z15 the raster tiles only stretch.
 */
export const FOCUS_MIN_ZOOM = 11;
export const FOCUS_MAX_ZOOM = 15;

/** The camera move that shows an answer's frame clear of the padding, within the zoom limits. */
export function showFrame(map: MapLibre, frame: LngLat[], padding: PaddingOptions, duration: number): void {
  if (frame.length > 1) {
    const box = bounds(frame);
    const camera = map.cameraForBounds(box, { padding, maxZoom: FOCUS_MAX_ZOOM });
    if (camera?.zoom !== undefined && camera.zoom < FOCUS_MIN_ZOOM && camera.center) {
      // too big for z11: halfway between its middle and its start, where the answer counts from
      const [lng, lat] = Array.isArray(camera.center) ? camera.center : [(camera.center as { lng: number }).lng, (camera.center as { lat: number }).lat];
      const [startLng, startLat] = frame[0]!;
      map.easeTo({ center: [(Number(lng) + startLng) / 2, (Number(lat) + startLat) / 2], zoom: FOCUS_MIN_ZOOM, duration });
      return;
    }
    map.fitBounds(box, { padding, maxZoom: FOCUS_MAX_ZOOM, duration });
  } else if (frame[0]) map.easeTo({ center: [frame[0][0], frame[0][1]], zoom: 14, duration });
}

export function bounds(points: LngLat[]): [[number, number], [number, number]] {
  const lng = points.map((p) => p[0]);
  const lat = points.map((p) => p[1]);
  return [
    [Math.min(...lng), Math.min(...lat)],
    [Math.max(...lng), Math.max(...lat)],
  ];
}

// The answer focus for the map screen's route map: the ask panel sets it, the
// map draws it. Null clears it and the map shows the stage again.
let shown: MapFocus | null = null;
const listeners = new Set<() => void>();

export function showMapFocus(focus: MapFocus | null): void {
  if (focus === shown) return;
  shown = focus;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useMapFocus(): MapFocus | null {
  return useSyncExternalStore(subscribe, () => shown, () => null);
}

/** The route line each map draws; the answer's stretches go right above it. */
const ROUTE_LINES = new Set(['route-line', 'route']);

/**
 * The focus layers placed in a style's layer list: its stretches right above the route line, so the
 * names the map draws after the route (peaks, places on the Karte map) stay above them; its pins and
 * "here" on top of everything.
 */
export function placeFocus(layers: LayerSpecification[], theme: ThemeName): LayerSpecification[] {
  const focus = focusLayers(theme);
  const lines = focus.filter((layer) => layer.type === 'line');
  const points = focus.filter((layer) => layer.type !== 'line');
  const route = layers.findIndex((layer) => ROUTE_LINES.has(layer.id));
  const at = route < 0 ? layers.length : route + 1;
  return [...layers.slice(0, at), ...lines, ...layers.slice(at), ...points];
}

/** The focus source and layers on top of a route style; without a focus (undefined) the style is unchanged. */
export function withFocus(style: StyleSpecification, focus: MapFocus | null | undefined, theme: ThemeName): StyleSpecification {
  if (focus === undefined) return style;
  return {
    ...style,
    sources: { ...style.sources, focus: { type: 'geojson', data: (focus?.data ?? NO_FOCUS) as unknown as GeoJSONSourceSpecification['data'] } },
    layers: placeFocus(style.layers, theme),
  };
}

/** Panel insets with the space the asking panel covers added. */
export function coveredInsets(insets: Insets, cover: Partial<Insets> | undefined): Insets {
  if (!cover) return insets;
  return {
    top: Math.max(insets.top, cover.top ?? 0),
    right: Math.max(insets.right, cover.right ?? 0),
    bottom: Math.max(insets.bottom, cover.bottom ?? 0),
    left: Math.max(insets.left, cover.left ?? 0),
  };
}
