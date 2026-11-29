import type { ThemeName } from '@wander/theme';
import type { LayerSpecification } from 'maplibre-gl';

/**
 * The saved (offline) map draws the same OpenMapTiles vector tiles as before, in colours close to
 * the online topographic map: green forest and meadows, grey rock and scree, white-blue glaciers,
 * red-brown dashed paths and dark peak names. The tiles carry no elevation, so there is no relief;
 * the download size stays as it was. Dark mode keeps the shared simple style.
 */
const LIGHT = {
  land: '#F1EEE4',
  forest: '#B5CF9C',
  meadow: '#DCE7C6',
  farmland: '#ECE8D2',
  wetland: '#CFE1D2',
  rock: '#D8D2C6',
  scree: '#E3DED3',
  glacier: '#EEF5F9',
  glacierEdge: '#8DB9D2',
  sand: '#EEE3C3',
  park: '#6E9B6E',
  water: '#A6CDE0',
  waterway: '#6FA8C8',
  building: '#C9BDAE',
  roadCasing: '#B7AE9E',
  road: '#FFFFFF',
  track: '#8E5A2C',
  path: '#B0412C',
  rail: '#6B6459',
  border: '#8F6FA0',
  label: '#2F3A33',
  peak: '#5A3E2B',
  waterLabel: '#3F6F8C',
  halo: 'rgba(255, 255, 255, 0.85)',
} as const;

const SOURCE = 'basemap';
const name = ['coalesce', ['get', 'name:de'], ['get', 'name']] as unknown as string;

/** Base layers for the saved vector map, or null where the shared style stays (dark mode). */
export function outdoorLayers(theme: ThemeName): { land: string; fills: LayerSpecification[]; symbols: LayerSpecification[] } | null {
  if (theme === 'dark') return null;
  const c = LIGHT;
  const cover = (id: string, filter: unknown, color: string, opacity = 1): LayerSpecification => ({
    id,
    type: 'fill',
    source: SOURCE,
    'source-layer': 'landcover',
    filter: filter as never,
    paint: { 'fill-color': color, 'fill-opacity': opacity, 'fill-antialias': false },
  });
  const subclass = (...names: string[]) => ['in', ['get', 'subclass'], ['literal', names]];
  const kind = (...names: string[]) => ['in', ['get', 'class'], ['literal', names]];
  const fills: LayerSpecification[] = [
    cover('outdoor-farmland', kind('farmland'), c.farmland),
    cover('outdoor-meadow', kind('grass'), c.meadow),
    cover('outdoor-wetland', kind('wetland'), c.wetland),
    cover('outdoor-sand', kind('sand'), c.sand),
    cover('outdoor-rock', ['all', kind('rock'), ['!', subclass('scree', 'shingle')]], c.rock),
    cover('outdoor-scree', ['all', kind('rock'), subclass('scree', 'shingle')], c.scree),
    cover('outdoor-forest', kind('wood'), c.forest, 0.9),
    cover('outdoor-glacier', kind('ice'), c.glacier),
    {
      id: 'outdoor-glacier-edge',
      type: 'line',
      source: SOURCE,
      'source-layer': 'landcover',
      filter: kind('ice') as never,
      paint: { 'line-color': c.glacierEdge, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 15, 1.2], 'line-dasharray': [3, 2] },
    },
    {
      id: 'outdoor-park',
      type: 'line',
      source: SOURCE,
      'source-layer': 'park',
      paint: { 'line-color': c.park, 'line-opacity': 0.6, 'line-width': 1.2, 'line-dasharray': [4, 2] },
    },
    { id: 'outdoor-water', type: 'fill', source: SOURCE, 'source-layer': 'water', paint: { 'fill-color': c.water } },
    {
      id: 'outdoor-waterway',
      type: 'line',
      source: SOURCE,
      'source-layer': 'waterway',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.waterway, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 13, 1.2, 16, 2.6] },
    },
    {
      id: 'outdoor-buildings',
      type: 'fill',
      source: SOURCE,
      'source-layer': 'building',
      minzoom: 13,
      paint: { 'fill-color': c.building },
    },
    {
      id: 'outdoor-border',
      type: 'line',
      source: SOURCE,
      'source-layer': 'boundary',
      filter: ['<=', ['get', 'admin_level'], 4] as never,
      paint: { 'line-color': c.border, 'line-opacity': 0.7, 'line-width': 1.4, 'line-dasharray': [5, 2, 1, 2] },
    },
    {
      id: 'outdoor-road-casing',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: kind('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service') as never,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.roadCasing, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 14, 3.6, 17, 8] },
    },
    {
      id: 'outdoor-road',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: kind('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service') as never,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.road, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 2.2, 17, 6] },
    },
    {
      id: 'outdoor-track',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      minzoom: 11,
      filter: kind('track') as never,
      paint: { 'line-color': c.track, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 1.6], 'line-dasharray': [4, 2] },
    },
    {
      id: 'outdoor-path',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      minzoom: 11,
      filter: kind('path') as never,
      paint: { 'line-color': c.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 1.5], 'line-dasharray': [2.5, 1.5] },
    },
    {
      id: 'outdoor-rail',
      type: 'line',
      source: SOURCE,
      'source-layer': 'transportation',
      filter: kind('rail', 'transit') as never,
      paint: { 'line-color': c.rail, 'line-width': 1.2, 'line-dasharray': [5, 3] },
    },
  ];
  const text = (color: string) => ({ 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.5 });
  const symbols: LayerSpecification[] = [
    {
      id: 'outdoor-water-names',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'water_name',
      layout: { 'text-field': name, 'text-size': 11, 'text-max-width': 6, 'text-font': ['Noto Sans Italic'] },
      paint: text(c.waterLabel),
    },
    {
      id: 'outdoor-peaks',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'mountain_peak',
      minzoom: 10,
      layout: {
        'text-field': ['case', ['has', 'ele'], ['concat', '▲ ', name, '\n', ['to-string', ['get', 'ele']], ' m'], ['concat', '▲ ', name]] as unknown as string,
        'text-size': 11,
        'text-max-width': 8,
        'text-font': ['Noto Sans Italic'],
        'symbol-sort-key': ['get', 'rank'] as unknown as number,
      },
      paint: text(c.peak),
    },
    {
      id: 'outdoor-places',
      type: 'symbol',
      source: SOURCE,
      'source-layer': 'place',
      layout: {
        'text-field': name,
        'text-size': ['match', ['get', 'class'], ['city', 'town'], 15, 'village', 13, 11.5] as unknown as number,
        'text-max-width': 7,
        'text-font': ['Noto Sans Bold'],
        'symbol-sort-key': ['get', 'rank'] as unknown as number,
      },
      paint: text(c.label),
    },
  ];
  return { land: c.land, fills, symbols };
}
