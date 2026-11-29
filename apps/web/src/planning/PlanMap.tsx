import { useEffect, useMemo, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { colors, type ThemeName } from '@wander/theme';
import type { Coord, Itinerary } from '@wander/planning';
import type { PlanResult } from './client.ts';
import { MapLocation } from '../map/MapLocation.tsx';
import { deviceMarker } from '../map/deviceMarker.ts';
import { disposeMap, trackMap } from '../map/registry.ts';
import { DEFAULT_BASEMAP } from '../map/basemaps.ts';
import { startCreditsClosed } from '../map/credits.ts';
import { dayColor } from './days.tsx';
import { buildStyle } from '../map/style.ts';
import type { RouteParts } from '../map/routeData.ts';
// route-hazards-pois
import { annotationData, usePlanAnnotations } from './annotations.ts';
import { PlanAnnotationNote } from './PlanAnnotationNote.tsx';

maplibregl.setWorkerUrl(workerUrl);

/** The workspace's default basemap (the topographic map) without its tour layers. */
const EMPTY_ROUTE = { line: { coordinates: [] }, others: [], intervals: [], selected: null } as unknown as RouteParts;

/** One line per day; the selected itinerary's days in their day colours, the others muted. */
function data(plan: PlanResult | undefined, itineraries: readonly Itinerary[], selected: string, theme: ThemeName) {
  const lines = itineraries.flatMap((it) =>
    it.days
      .filter((day) => day.coordinates.length > 1)
      .map((day, i) => ({
        type: 'Feature' as const,
        properties: { id: `${it.id}-${day.day}`, selected: it.id === selected, color: dayColor(theme, i) },
        geometry: { type: 'LineString' as const, coordinates: day.coordinates.map(([x, y]) => [x, y]) },
      })),
  );
  const active = itineraries.find((it) => it.id === selected);
  const multi = (active?.days.length ?? 0) > 1;
  const points = plan && !multi
    ? [plan.start, ...plan.places].map((p, i) => ({
        type: 'Feature' as const,
        properties: { name: i === 0 ? `Start: ${p.name}` : p.name },
        geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] },
      }))
    : [];
  // Day numbers at each day's end (the overnight), and the start of day 1.
  const markers = multi && active
    ? active.days.flatMap((day, i) => {
        const end = day.coordinates[day.coordinates.length - 1] ?? [day.waypoints[day.waypoints.length - 1]!.lon, day.waypoints[day.waypoints.length - 1]!.lat];
        const startPoint = day.coordinates[0] ?? [day.waypoints[0]!.lon, day.waypoints[0]!.lat];
        const last = i === active.days.length - 1;
        return [
          ...(i === 0 ? [{ label: 'S', title: `Start: ${day.startName}`, at: [startPoint[0], startPoint[1]] as [number, number], color: dayColor(theme, 0) }] : []),
          { label: String(day.day), title: last ? `Ziel Tag ${day.day}: ${day.endName}` : `Nach Tag ${day.day}: ${day.overnight.name || day.endName}`, at: [end[0], end[1]] as [number, number], color: dayColor(theme, i) },
        ];
      })
    : [];
  return { lines: { type: 'FeatureCollection' as const, features: lines }, points: { type: 'FeatureCollection' as const, features: points }, markers };
}

function markerElement(label: string, title: string, color: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'plan-day-marker';
  el.textContent = label;
  el.title = title;
  el.style.setProperty('--day-color', color);
  return el;
}

/** Draws the measured alternatives; the list beside it is the accessible way to select one. */
export function PlanMap({ plan, itineraries, selected, theme }: { plan: PlanResult | undefined; itineraries: readonly Itinerary[]; selected: string; theme: ThemeName }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const positionMarker = useRef<maplibregl.Marker | undefined>(undefined);
  // route-hazards-pois: the selected variant as one line over all its days.
  const line = useMemo(() => itineraries.find((it) => it.id === selected)?.days.flatMap((day) => day.coordinates) as Coord[] | undefined, [itineraries, selected]);
  const annotations = usePlanAnnotations(line);
  const latest = useRef({ plan, itineraries, selected, theme, line, annotations });
  latest.current = { plan, itineraries, selected, theme, line, annotations };
  const markers = useRef<maplibregl.Marker[]>([]);

  // route-hazards-pois: hazard stretches and places of the selected variant.
  const syncAnnotations = () => {
    const m = map.current;
    if (!m || !ready.current || !m.getSource('plan-hazards')) return;
    const d = annotationData(latest.current.line, latest.current.annotations);
    (m.getSource('plan-hazards') as maplibregl.GeoJSONSource).setData(d.hazards as never);
    (m.getSource('plan-pois') as maplibregl.GeoJSONSource).setData(d.pois as never);
  };

  const sync = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const d = data(latest.current.plan, latest.current.itineraries, latest.current.selected, latest.current.theme);
    (m.getSource('plan-lines') as maplibregl.GeoJSONSource).setData(d.lines);
    (m.getSource('plan-points') as maplibregl.GeoJSONSource).setData(d.points);
    for (const marker of markers.current) marker.remove();
    markers.current = d.markers.map((mk) => new maplibregl.Marker({ element: markerElement(mk.label, mk.title, mk.color) }).setLngLat(mk.at).addTo(m));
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
    trackMap(m);
    startCreditsClosed(m, container.current);
    m.on('load', () => {
      m.addSource('plan-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('plan-points', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'plan-casing', type: 'line', source: 'plan-lines', paint: { 'line-color': c.land, 'line-width': ['case', ['get', 'selected'], 8, 5] } });
      m.addLayer({
        id: 'plan-line',
        type: 'line',
        source: 'plan-lines',
        paint: {
          'line-color': ['case', ['get', 'selected'], ['get', 'color'], c.textSecondary],
          'line-width': ['case', ['get', 'selected'], 5, 2.5],
          'line-dasharray': ['case', ['get', 'selected'], ['literal', [1, 0]], ['literal', [2, 1.5]]],
        },
        layout: { 'line-sort-key': ['case', ['get', 'selected'], 1, 0], 'line-join': 'round', 'line-cap': 'round' },
      });
      m.addLayer({ id: 'plan-points', type: 'circle', source: 'plan-points', paint: { 'circle-radius': 6, 'circle-color': c.inspector, 'circle-stroke-color': c.textPrimary, 'circle-stroke-width': 2 } });
      // route-hazards-pois: hazard stretches over the selected line, with a casing, and small place dots.
      m.addSource('plan-hazards', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('plan-pois', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'plan-hazard-casing', type: 'line', source: 'plan-hazards', layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': c.inspector, 'line-width': 9 } });
      m.addLayer({
        id: 'plan-hazard',
        type: 'line',
        source: 'plan-hazards',
        layout: { 'line-cap': 'butt', 'line-join': 'round', 'line-sort-key': ['case', ['==', ['get', 'severity'], 'hazard'], 1, 0] },
        paint: {
          'line-color': ['case', ['==', ['get', 'severity'], 'hazard'], c.hazard, c.caution],
          'line-width': 5,
          // Caution is dashed, hazard solid, so the two differ without colour.
          'line-dasharray': ['case', ['==', ['get', 'severity'], 'hazard'], ['literal', [1, 0]], ['literal', [1.4, 0.8]]],
        },
      });
      m.addLayer({
        id: 'plan-poi',
        type: 'circle',
        source: 'plan-pois',
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 15, 5], 'circle-color': c.inspector, 'circle-stroke-color': c.textPrimary, 'circle-stroke-width': 1.5 },
      });
      ready.current = true;
      sync();
      syncAnnotations();
    });
    return () => {
      ready.current = false;
      positionMarker.current = undefined;
      map.current = null;
      disposeMap(m);
    };
  }, [theme]);

  useEffect(sync, [plan, itineraries, selected]);
  useEffect(syncAnnotations, [line, annotations]); // route-hazards-pois

  return (
    <>
      <div ref={container} className="plan-map" role="region" aria-label="Karte mit den gemessenen Varianten, jeder Tag in eigener Farbe" />
      <MapLocation onLocation={([longitude, latitude]) => {
        const current = map.current;
        if (!current) return;
        positionMarker.current ??= deviceMarker([longitude, latitude]).addTo(current);
        positionMarker.current.setLngLat([longitude, latitude]);
        const { clientWidth: width, clientHeight: height } = current.getContainer();
        current.easeTo({
          center: [longitude, latitude],
          padding: width > 760 ? { left: Math.min(488, width / 2) } : { bottom: Math.round(height * 0.68) },
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450,
        });
      }} />
      {/* route-hazards-pois */}
      <PlanAnnotationNote state={annotations} />
    </>
  );
}
