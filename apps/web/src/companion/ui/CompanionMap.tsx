// The tour on the map above the answer: what the answer talks about is drawn
// over the whole route. Works offline with the route alone when no tiles load.
import type { Tour } from '@wander/contracts';
import type { AnswerFocus } from '@wander/offline/companion';
import { colors, type ThemeName } from '@wander/theme';
import type { FilterSpecification, GeoJSONSource, Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { buildStyle } from '../../map/style.ts';
import { canUseWebGL } from '../../map/webgl.ts';
import { measureLine } from '../../tour/geometry.ts';
import type { LngLat } from '../../tour/model.ts';

type Position = AnswerFocus['here']['position'];

const theme = (): ThemeName => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

function features(focus: AnswerFocus | null) {
  const line = (coordinates: Position[], properties: Record<string, unknown>) => ({
    type: 'Feature' as const,
    properties,
    geometry: { type: 'LineString' as const, coordinates },
  });
  const point = (coordinates: Position, properties: Record<string, unknown>) => ({
    type: 'Feature' as const,
    properties,
    geometry: { type: 'Point' as const, coordinates },
  });
  if (!focus) return { type: 'FeatureCollection' as const, features: [] };
  return {
    type: 'FeatureCollection' as const,
    features: [
      ...focus.stretches.filter((s) => s.coordinates.length > 1).map((s) => line(s.coordinates, { kind: s.kind })),
      ...focus.exits.filter((e) => e.coordinates.length > 1).map((e) => line(e.coordinates, { kind: 'exit', label: e.label })),
      ...focus.hazards.filter((h) => h.coordinates.length > 1).map((h) => line(h.coordinates, { kind: h.severity, label: h.title })),
      ...focus.pins.map((pin) => point(pin.position, { kind: 'pin', label: pin.label })),
      point(focus.here.position, { kind: 'here' }),
    ],
  };
}

/** What the camera shows: the answer's part of the tour, or the whole route. */
function frame(focus: AnswerFocus | null, route: Position[]): Position[] {
  if (!focus) return route;
  const parts: Position[] = [];
  if (focus.pins.length) parts.push(focus.here.position, ...focus.pins.map((pin) => pin.position));
  else if (focus.exits.length) parts.push(...focus.exits.flatMap((exit) => exit.coordinates), focus.here.position);
  else if (focus.hazards.length) parts.push(...focus.hazards.flatMap((hazard) => hazard.coordinates), focus.here.position);
  else for (const stretch of focus.stretches) parts.push(...stretch.coordinates);
  return parts.length > 1 ? parts : route;
}

function bounds(points: Position[]): [[number, number], [number, number]] {
  const lng = points.map((p) => p[0]);
  const lat = points.map((p) => p[1]);
  return [
    [Math.min(...lng), Math.min(...lat)],
    [Math.max(...lng), Math.max(...lat)],
  ];
}

export function CompanionMap({ tour, focus }: { tour: Tour | null; focus: AnswerFocus | null }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(() => !canUseWebGL());
  const route = tour ? tour.stages.flatMap((stage) => stage.geometry.coordinates as Position[]) : [];
  const routeKey = tour?.id ?? '';

  useEffect(() => {
    if (!tour || failed || !container.current) return;
    let live = true;
    let created: MapLibre | null = null;
    void import('./maplibre.ts')
      .then(({ maplibregl }) => {
        if (!live || !container.current) return;
        const c = colors[theme()];
        const distanceM = tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0);
        const style = buildStyle({
          theme: theme(),
          basemap: 'topo',
          route: { line: measureLine(route as unknown as LngLat[], distanceM), others: [], intervals: [], selected: null },
          contours: null,
        });
        const made = new maplibregl.Map({
          container: container.current,
          style,
          bounds: bounds(route),
          fitBoundsOptions: { padding: 24 },
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          maxPitch: 0,
        });
        created = made;
        made.touchZoomRotate.disableRotation();
        made.on('error', () => {});
        // the compact credits start closed on a phone; they would cover the route
        made.once('load', () => {
          const credits = container.current?.querySelector('.maplibregl-ctrl-attrib');
          credits?.classList.remove('maplibregl-compact-show');
          credits?.removeAttribute('open');
        });
        made.on('load', () => {
          const m = made;
          m.setPaintProperty('route-line', 'line-color', c.contour);
          m.addSource('focus', { type: 'geojson', data: features(null) });
          const kind = (value: string) => ['==', ['get', 'kind'], value] as unknown as FilterSpecification;
          const width = (w: number) => ['interpolate', ['linear'], ['zoom'], 10, w * 0.6, 15, w * 1.2] as unknown as number;
          m.addLayer({ id: 'focus-back', type: 'line', source: 'focus', filter: kind('back'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route, 'line-opacity': 0.5, 'line-width': width(5) } });
          m.addLayer({ id: 'focus-ahead', type: 'line', source: 'focus', filter: kind('ahead'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route, 'line-width': width(6) } });
          m.addLayer({ id: 'focus-caution', type: 'line', source: 'focus', filter: kind('caution'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.caution, 'line-width': width(8) } });
          m.addLayer({ id: 'focus-hazard', type: 'line', source: 'focus', filter: kind('hazard'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.hazard, 'line-width': width(8) } });
          m.addLayer({ id: 'focus-exit', type: 'line', source: 'focus', filter: kind('exit'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.caution, 'line-width': width(4), 'line-dasharray': [1.2, 1.4] } });
          m.addLayer({ id: 'focus-pin', type: 'circle', source: 'focus', filter: kind('pin'), paint: { 'circle-radius': 8, 'circle-color': c.caution, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } });
          m.addLayer({ id: 'focus-pin-label', type: 'symbol', source: 'focus', filter: kind('pin'), layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': c.textPrimary, 'text-halo-color': c.inspector, 'text-halo-width': 1.5 } });
          m.addLayer({ id: 'focus-here-halo', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 16, 'circle-color': c.route, 'circle-opacity': 0.2 } });
          m.addLayer({ id: 'focus-here', type: 'circle', source: 'focus', filter: kind('here'), paint: { 'circle-radius': 7, 'circle-color': c.route, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2.5 } });
          setReady(true);
        });
        map.current = made;
      })
      .catch(() => setFailed(true));
    return () => {
      live = false;
      created?.remove();
      map.current = null;
      setReady(false);
    };
  }, [routeKey, failed]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('focus') as GeoJSONSource | undefined)?.setData(features(focus));
    const points = frame(focus, route);
    if (points.length > 1) m.fitBounds(bounds(points), { padding: { top: 40, bottom: 40, left: 32, right: 32 }, maxZoom: 15, duration: 500 });
    else if (points[0]) m.easeTo({ center: points[0], zoom: 14, duration: 500 });
  }, [focus, ready]);

  if (failed) return <div className="companion-map companion-map-off">Karte nicht verfügbar; die Antwort steht unten.</div>;
  return <div ref={container} className="companion-map" role="img" aria-label="Karte der Tour mit dem Teil, um den es in der Antwort geht" />;
}
