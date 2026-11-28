import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { colors, type ThemeName } from '@wander/theme';
import type { PlanResult } from './client.ts';
import { DEFAULT_BASEMAP } from '../map/basemaps.ts';
import { buildStyle } from '../map/style.ts';
import type { RouteParts } from '../map/routeData.ts';

maplibregl.setWorkerUrl(workerUrl);

/** The workspace's default basemap (the topographic map) without its tour layers. */
const EMPTY_ROUTE = { line: { coordinates: [] }, others: [], intervals: [], selected: null } as unknown as RouteParts;

function data(plan: PlanResult | undefined, selected: string) {
  const lines = (plan?.alternatives ?? []).map((alt) => ({
    type: 'Feature' as const,
    properties: { id: alt.id, selected: alt.id === selected },
    geometry: { type: 'LineString' as const, coordinates: alt.coordinates.map(([x, y]) => [x, y]) },
  }));
  const points = plan
    ? [plan.start, ...plan.places].map((p, i) => ({
        type: 'Feature' as const,
        properties: { name: i === 0 ? `Start: ${p.name}` : p.name },
        geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] },
      }))
    : [];
  return { lines: { type: 'FeatureCollection' as const, features: lines }, points: { type: 'FeatureCollection' as const, features: points } };
}

/** Draws the measured alternatives; the list beside it is the accessible way to select one. */
export function PlanMap({ plan, selected, theme }: { plan: PlanResult | undefined; selected: string; theme: ThemeName }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const latest = useRef({ plan, selected });
  latest.current = { plan, selected };

  const sync = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const d = data(latest.current.plan, latest.current.selected);
    (m.getSource('plan-lines') as maplibregl.GeoJSONSource).setData(d.lines);
    (m.getSource('plan-points') as maplibregl.GeoJSONSource).setData(d.points);
    const coords = d.lines.features.flatMap((f) => f.geometry.coordinates);
    if (coords.length > 1) {
      const b = coords.reduce((acc, c) => acc.extend(c as [number, number]), new maplibregl.LngLatBounds(coords[0] as [number, number], coords[0] as [number, number]));
      // Keep the route clear of the panel: beside it on wide screens, above the bottom sheet on phones.
      const { clientWidth: w, clientHeight: h } = m.getContainer();
      const padding = w > 760 ? { top: 48, right: 48, bottom: 48, left: Math.min(488, w / 2) } : { top: 32, right: 32, left: 32, bottom: Math.round(h * 0.62) + 24 };
      m.fitBounds(b, { padding, duration: 0 });
    }
  };

  useEffect(() => {
    if (!container.current) return;
    const c = colors[theme];
    const m = new maplibregl.Map({ container: container.current, style: buildStyle({ theme, basemap: DEFAULT_BASEMAP, route: EMPTY_ROUTE, contours: null }), center: [11.75, 47.7], zoom: 10, attributionControl: { compact: true } });
    map.current = m;
    m.on('load', () => {
      m.addSource('plan-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('plan-points', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'plan-casing', type: 'line', source: 'plan-lines', paint: { 'line-color': c.land, 'line-width': ['case', ['get', 'selected'], 8, 5] } });
      m.addLayer({
        id: 'plan-line',
        type: 'line',
        source: 'plan-lines',
        paint: {
          'line-color': ['case', ['get', 'selected'], c.route, c.textSecondary],
          'line-width': ['case', ['get', 'selected'], 5, 2.5],
          'line-dasharray': ['case', ['get', 'selected'], ['literal', [1, 0]], ['literal', [2, 1.5]]],
        },
        layout: { 'line-sort-key': ['case', ['get', 'selected'], 1, 0], 'line-join': 'round', 'line-cap': 'round' },
      });
      m.addLayer({ id: 'plan-points', type: 'circle', source: 'plan-points', paint: { 'circle-radius': 6, 'circle-color': c.inspector, 'circle-stroke-color': c.textPrimary, 'circle-stroke-width': 2 } });
      ready.current = true;
      sync();
    });
    return () => {
      ready.current = false;
      m.remove();
    };
  }, [theme]);

  useEffect(sync, [plan, selected]);

  return <div ref={container} className="plan-map" role="img" aria-label="Karte mit den gemessenen Varianten" />;
}
