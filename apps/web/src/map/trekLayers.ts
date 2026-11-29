// MapLibre layers for the whole trek (see trek.ts): the stages not walked
// today thin and dim, the walked one as the route, hazard stretches of every
// stage on top of the line, and a wide invisible line that takes the taps.
import { colors, type ThemeName } from '@wander/theme';
import type { FilterSpecification, GeoJSONSourceSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { TrekCollection } from './trek.ts';

export const TREK_SOURCE = 'trek';
/** The layer a tap on a hazard stretch is read from. */
export const TREK_HAZARD_HIT = 'trek-hazards-hit';

const isStage = ['==', ['get', 'trek'], 'stage'];
const isHazard = ['==', ['get', 'trek'], 'hazard'];
const isActive = ['==', ['get', 'active'], true];
const all = (...parts: unknown[]) => ['all', ...parts] as unknown as FilterSpecification;
const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
const zoomed = (low: number, mid: number, high: number) => ['interpolate', ['linear'], ['zoom'], 10, low, 14, mid, 17, high] as unknown as number;
/** Zoom must stay the top-level input of a line width; the walked stage is wider at every stop. */
const byStage = (active: [number, number, number], other: [number, number, number]) =>
  ['interpolate', ['linear'], ['zoom'], 10, ['case', isActive, active[0], other[0]], 14, ['case', isActive, active[1], other[1]], 17, ['case', isActive, active[2], other[2]]] as unknown as number;

export function trekSource(trek: TrekCollection): GeoJSONSourceSpecification {
  return { type: 'geojson', data: trek as unknown as GeoJSONSourceSpecification['data'] };
}

/** The stages not walked today: thinner and dimmer than the walked one. */
export function trekOtherStages(theme: ThemeName, aerial = false): LayerSpecification {
  const c = colors[theme];
  return {
    id: 'trek-stages-other',
    type: 'line',
    source: TREK_SOURCE,
    filter: all(isStage, ['!', isActive]),
    layout: round,
    paint: { 'line-color': aerial ? '#FFFFFF' : c.route, 'line-opacity': 0.5, 'line-width': zoomed(1.5, 2.5, 3.5) },
  };
}

/** Hazard stretches on every stage: full width on the walked stage, narrower and fainter on the others. */
export function trekHazards(theme: ThemeName, options: { otherStagesOnly?: boolean } = {}): LayerSpecification[] {
  const c = colors[theme];
  const severity = ['match', ['get', 'severity'], 'hazard', c.hazard, c.caution] as unknown as string;
  const filter = options.otherStagesOnly ? all(isHazard, ['!', isActive]) : all(isHazard);
  return [
    {
      id: 'trek-hazards-casing',
      type: 'line',
      source: TREK_SOURCE,
      filter,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': c.inspector,
        'line-opacity': ['case', isActive, 0.9, 0.6] as unknown as number,
        'line-width': byStage([5, 8, 10], [3.5, 5, 7]),
      },
    },
    {
      id: 'trek-hazards',
      type: 'line',
      source: TREK_SOURCE,
      filter,
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': severity,
        'line-opacity': ['case', isActive, 1, 0.75] as unknown as number,
        'line-width': byStage([3, 5, 6.5], [2, 3, 4.5]),
      },
    },
    // fingertip-wide and invisible: a tap near a stretch opens its explanation
    {
      id: TREK_HAZARD_HIT,
      type: 'line',
      source: TREK_SOURCE,
      filter,
      layout: round,
      paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 26 },
    },
  ];
}

/**
 * Hazard layers placed over the route and over an answer's stretches (so a
 * focus never hides them), below the answer's pins.
 */
export function insertTrekHazards(layers: LayerSpecification[], hazards: LayerSpecification[]): LayerSpecification[] {
  const lastFocusLine = layers.reduce((at, layer, index) => ('source' in layer && layer.source === 'focus' && layer.type === 'line' ? index : at), -1);
  const route = layers.findIndex((layer) => layer.id === 'route' || layer.id === 'route-line');
  const at = lastFocusLine >= 0 ? lastFocusLine + 1 : route >= 0 ? route + 1 : layers.length;
  return [...layers.slice(0, at), ...hazards, ...layers.slice(at)];
}

/**
 * The Karte map (style.ts) draws the walked stage with its own intervals and the
 * others dashed; this adds the hazard stretches of the other stages above them.
 */
export function withTrek(style: StyleSpecification, trek: TrekCollection | undefined, theme: ThemeName): StyleSpecification {
  if (!trek || !trek.features.some((feature) => feature.properties.trek === 'hazard' && !feature.properties.active)) return style;
  const others = style.layers.findIndex((layer) => layer.id === 'route-others');
  const at = others >= 0 ? others + 1 : style.layers.length;
  const hazards = trekHazards(theme, { otherStagesOnly: true }).filter((layer) => layer.id !== TREK_HAZARD_HIT);
  return {
    ...style,
    sources: { ...style.sources, [TREK_SOURCE]: trekSource(trek) },
    layers: [...style.layers.slice(0, at), ...hazards, ...style.layers.slice(at)],
  };
}
