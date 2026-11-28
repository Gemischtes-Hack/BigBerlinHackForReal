import { colors, mix, type ThemeName } from '@wander/theme';
import type { LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import type { Basemap } from '../ui/hooks.ts';
import type { RouteParts } from './routeData.ts';

/**
 * Keyless sources. Attribution strings follow each provider's wording;
 * terms and offline rights are recorded in the map-workspace pull request.
 */
export const SOURCES = {
  vector: {
    tileJson: 'https://tiles.openfreemap.org/planet',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  },
  elevation: {
    tiles: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    maxzoom: 15,
    attribution:
      'Gelände: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">Mapzen, EU-DEM (Copernicus), USGS, NOAA</a>',
  },
  aerial: {
    tiles: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
    maxzoom: 19,
    attribution: '<a href="https://www.swisstopo.admin.ch" target="_blank" rel="noreferrer">© swisstopo</a>',
  },
} as const;

const FONT_REGULAR = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];
const FONT_ITALIC = ['Noto Sans Italic'];

const lineString = (coordinates: readonly (readonly [number, number])[], properties: Record<string, unknown> = {}) => ({
  type: 'Feature' as const,
  properties,
  geometry: { type: 'LineString' as const, coordinates: coordinates.map(([lng, lat]) => [lng, lat]) },
});

const collection = (features: ReturnType<typeof lineString>[]) => ({ type: 'FeatureCollection' as const, features });

export interface StyleInput {
  theme: ThemeName;
  basemap: Basemap;
  route: RouteParts;
  /** Protocol URLs from maplibre-contour; absent until the plugin has loaded. */
  contours: { demTiles: string; contourTiles: string } | null;
}

export function buildStyle({ theme, basemap, route, contours }: StyleInput): StyleSpecification {
  const c = colors[theme];
  const aerial = basemap === 'aerial';
  const dark = theme === 'dark';

  // Map-only tones are blends of the semantic roles, so both themes stay in
  // one family without adding colours to the design table.
  const forest = mix(c.land, c.contour, 0.38);
  const snow = dark ? mix(c.land, c.textPrimary, 0.16) : mix(c.land, '#FFFFFF', 0.72);
  const rock = mix(c.land, c.contour, 0.16);
  const water = dark ? mix(c.land, '#5E8FA3', 0.5) : mix(c.land, '#8FB4C2', 0.62);
  const path = mix(c.contour, c.textSecondary, 0.55);
  const road = aerial ? 'rgba(255, 255, 255, 0.55)' : dark ? mix(c.land, c.contour, 0.55) : mix(c.land, '#FFFFFF', 0.8);
  const label = aerial ? '#FFFFFF' : c.textSecondary;
  const halo = aerial ? 'rgba(0, 0, 0, 0.72)' : c.land;

  const sources: Record<string, SourceSpecification> = {
    basemap: { type: 'vector', url: SOURCES.vector.tileJson },
    'route-others': { type: 'geojson', data: collection(route.others.map((coords) => lineString(coords))) },
    route: { type: 'geojson', data: collection([lineString(route.line.coordinates)]) },
    'route-intervals': {
      type: 'geojson',
      data: collection(route.intervals.map((i) => lineString(i.coordinates, { severity: i.severity }))),
    },
    'route-selected': {
      type: 'geojson',
      data: collection(route.selected ? [lineString(route.selected.coordinates, { severity: route.selected.hazard.severity })] : []),
    },
  };
  if (aerial) {
    sources.aerial = {
      type: 'raster',
      tiles: [SOURCES.aerial.tiles],
      tileSize: 256,
      maxzoom: SOURCES.aerial.maxzoom,
      attribution: SOURCES.aerial.attribution,
    };
  }
  if (contours) {
    sources.dem = {
      type: 'raster-dem',
      encoding: 'terrarium',
      tiles: [contours.demTiles],
      tileSize: 256,
      maxzoom: SOURCES.elevation.maxzoom,
      attribution: SOURCES.elevation.attribution,
    };
    sources.contours = { type: 'vector', tiles: [contours.contourTiles], maxzoom: SOURCES.elevation.maxzoom };
  }

  const severityColor = ['match', ['get', 'severity'], 'hazard', c.hazard, c.caution] as unknown as string;
  const routeWidth = ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 5, 17, 7] as unknown as number;
  const casingWidth = ['interpolate', ['linear'], ['zoom'], 10, 6, 14, 9.5, 17, 12.5] as unknown as number;
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;

  const terrain: LayerSpecification[] = aerial
    ? [{ id: 'aerial', type: 'raster', source: 'aerial', paint: { 'raster-fade-duration': 0 } }]
    : [
        {
          id: 'landcover-forest',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landcover',
          filter: ['==', ['get', 'class'], 'wood'],
          paint: { 'fill-color': forest, 'fill-opacity': 0.75 },
        },
        {
          id: 'landcover-rock',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landcover',
          filter: ['==', ['get', 'class'], 'rock'],
          paint: { 'fill-color': rock },
        },
        {
          id: 'landcover-snow',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landcover',
          filter: ['==', ['get', 'class'], 'ice'],
          paint: { 'fill-color': snow },
        },
        ...(contours
          ? ([
              {
                id: 'hillshade',
                type: 'hillshade',
                source: 'dem',
                paint: {
                  'hillshade-exaggeration': 0.32,
                  'hillshade-shadow-color': dark ? '#000000' : mix(c.textPrimary, c.contour, 0.4),
                  'hillshade-highlight-color': dark ? mix(c.land, c.textPrimary, 0.35) : '#FFFFFF',
                  'hillshade-accent-color': dark ? '#000000' : c.contour,
                },
              },
            ] satisfies LayerSpecification[])
          : []),
        { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': water } },
        {
          id: 'waterway',
          type: 'line',
          source: 'basemap',
          'source-layer': 'waterway',
          paint: { 'line-color': water, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 2] },
        },
        ...(contours
          ? ([
              {
                id: 'contour-lines',
                type: 'line',
                source: 'contours',
                'source-layer': 'contours',
                paint: {
                  'line-color': c.contour,
                  'line-opacity': ['match', ['get', 'level'], 1, 0.95, 0.6],
                  'line-width': ['match', ['get', 'level'], 1, 1.2, 0.6],
                },
              },
            ] satisfies LayerSpecification[])
          : []),
        {
          id: 'buildings',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'building',
          minzoom: 14,
          paint: { 'fill-color': mix(c.land, c.contour, 0.7), 'fill-opacity': 0.7 },
        },
      ];

  const network: LayerSpecification[] = [
    {
      id: 'roads',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor', 'service']]],
      layout: round,
      paint: { 'line-color': road, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 16, 4] },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': aerial ? 'rgba(255, 255, 255, 0.6)' : path, 'line-width': 1, 'line-dasharray': [6, 3] },
    },
    {
      id: 'paths',
      type: 'line',
      source: 'basemap',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
      paint: {
        'line-color': aerial ? 'rgba(255, 255, 255, 0.7)' : path,
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, 1.4],
        'line-dasharray': [3, 2],
      },
    },
  ];

  const routeLayers: LayerSpecification[] = [
    {
      id: 'route-others',
      type: 'line',
      source: 'route-others',
      layout: round,
      paint: { 'line-color': aerial ? '#FFFFFF' : c.textSecondary, 'line-opacity': 0.55, 'line-width': 2, 'line-dasharray': [1.5, 2] },
    },
    {
      id: 'route-selected',
      type: 'line',
      source: 'route-selected',
      layout: round,
      paint: { 'line-color': severityColor, 'line-opacity': 0.34, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 14, 14, 22, 17, 28] },
    },
    // The casing keeps the route legible on snow, forest and imagery alike.
    { id: 'route-casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.inspector, 'line-width': casingWidth } },
    { id: 'route-line', type: 'line', source: 'route', layout: round, paint: { 'line-color': c.route, 'line-width': routeWidth } },
    {
      id: 'route-intervals',
      type: 'line',
      source: 'route-intervals',
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': severityColor, 'line-width': routeWidth },
    },
  ];

  const text = (size: number) => ({ 'text-color': label, 'text-halo-color': halo, 'text-halo-width': size > 12 ? 1.6 : 1.3 });
  const name = ['coalesce', ['get', 'name:de'], ['get', 'name']] as unknown as string;

  const labels: LayerSpecification[] = [
    ...(contours && !aerial
      ? ([
          {
            id: 'contour-labels',
            type: 'symbol',
            source: 'contours',
            'source-layer': 'contours',
            minzoom: 13,
            filter: ['>', ['get', 'level'], 0],
            layout: {
              'symbol-placement': 'line',
              'symbol-spacing': 420,
              'text-size': 10,
              'text-field': ['to-string', ['get', 'ele']],
              'text-font': FONT_REGULAR,
            },
            paint: { 'text-color': mix(c.contour, c.textSecondary, 0.6), 'text-halo-color': c.land, 'text-halo-width': 1.2 },
          },
        ] satisfies LayerSpecification[])
      : []),
    {
      id: 'water-names',
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'water_name',
      layout: { 'text-field': name, 'text-font': FONT_ITALIC, 'text-size': 11, 'text-max-width': 6 },
      paint: text(11),
    },
    {
      id: 'peaks',
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'mountain_peak',
      minzoom: 11,
      layout: {
        'text-field': ['case', ['has', 'ele'], ['concat', name, '\n', ['to-string', ['get', 'ele']], ' m'], name],
        'text-font': FONT_ITALIC,
        'text-size': 11,
        'text-max-width': 7,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: text(11),
    },
    {
      id: 'places',
      type: 'symbol',
      source: 'basemap',
      'source-layer': 'place',
      layout: {
        'text-field': name,
        'text-font': FONT_BOLD,
        'text-size': ['match', ['get', 'class'], ['city', 'town'], 15, 'village', 13, 11.5],
        'text-max-width': 7,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: text(13),
    },
  ];

  return {
    version: 8,
    name: `wander-${basemap}-${theme}`,
    glyphs: SOURCES.vector.glyphs,
    sources,
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': aerial ? '#1B1F1D' : c.land } },
      ...terrain,
      ...network,
      ...routeLayers,
      ...labels,
    ],
  };
}
