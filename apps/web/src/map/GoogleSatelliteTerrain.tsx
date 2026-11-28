import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { haversineM } from '@wander/contracts';
import { colors, type ThemeName } from '@wander/theme';
import { bounds, nearestOnLine } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import { authFailures, loadMaps } from './googleMaps.ts';
import type { MapHandle } from './MapLibreMap.tsx';
import type { RouteParts } from './routeData.ts';
import type { Insets } from './surface.ts';
import { stageSlopePatches } from './terrain/googleSlope.ts';

interface Props {
  ref: Ref<MapHandle>;
  route: RouteParts;
  stageId: string;
  elevationM: number;
  selectedPosition: LngLat | null;
  theme: ThemeName;
  insets: Insets;
  slope: boolean;
  onDistance(distanceM: number): void;
  onFail(): void;
}

const point = ([lng, lat]: LngLat) => ({ lat, lng });

export default function GoogleSatelliteTerrain(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [view, setView] = useState<{ map: google.maps.maps3d.Map3DElement; api: google.maps.Maps3DLibrary }>();
  const [slopeStatus, setSlopeStatus] = useState<'loading' | 'ready' | 'failed'>();
  const fit = (map: google.maps.maps3d.Map3DElement) => {
    const { route, elevationM } = latest.current;
    const [west, south, east, north] = bounds(route.line.coordinates);
    const span = haversineM([west, south], [east, north]);
    map.center = { lat: (south + north) / 2, lng: (west + east) / 2, altitude: elevationM };
    map.range = Math.max(600, span * 2.4);
    map.heading = 0;
    map.tilt = 55;
  };
  useImperativeHandle(props.ref, () => ({ showRoute: () => { if (view) fit(view.map); } }), [view]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const lifetime = new AbortController();
    const fail = () => { if (!lifetime.signal.aborted) latest.current.onFail(); };
    authFailures.add(fail);
    const timeout = window.setTimeout(fail, 22_000);
    let map: google.maps.maps3d.Map3DElement | undefined;
    void loadMaps().then((maps) => maps.importLibrary('maps3d') as Promise<google.maps.Maps3DLibrary>).then((api) => {
      if (lifetime.signal.aborted) return;
      map = new api.Map3DElement({ mode: 'SATELLITE', defaultUIHidden: true, maxTilt: 78,
        description: 'Satellitenkarte mit 3D-Gelände und Wanderroute' });
      const options = { signal: lifetime.signal };
      map.addEventListener('gmp-error', fail, options);
      map.addEventListener('gmp-steadychange', (event) => {
        if (!event.isSteady) return;
        window.clearTimeout(timeout);
        element.dataset['mapState'] = 'ready';
      }, options);
      map.addEventListener('gmp-click', (event) => {
        if (!('position' in event) || !event.position) return;
        const { lat, lng } = event.position;
        const { route, onDistance } = latest.current;
        const metresPerDegree = 111_320;
        const longitudeScale = Math.cos(lat * Math.PI / 180) * metresPerDegree;
        const projected = route.line.coordinates.map(([x, y]) => ({ x: (x - lng) * longitudeScale, y: (y - lat) * metresPerDegree }));
        const hit = nearestOnLine(projected, route.line.at, { x: 0, y: 0 });
        if (hit && hit.offsetPx <= 60) onDistance(hit.distanceM);
      }, options);
      fit(map);
      element.append(map);
      setView({ map, api });
    }).catch(fail);
    return () => {
      lifetime.abort();
      window.clearTimeout(timeout);
      authFailures.delete(fail);
      map?.remove();
    };
  }, []);

  useEffect(() => { if (view) fit(view.map); }, [view, props.stageId, props.elevationM]);

  useEffect(() => {
    if (!view) return;
    const { map, api } = view;
    const { route, theme } = props;
    const palette = colors[theme];
    const line = (coordinates: readonly LngLat[], strokeColor: string, strokeWidth: number, zIndex: number) =>
      new api.Polyline3DElement({
        path: coordinates.map(point), altitudeMode: 'CLAMP_TO_GROUND', drawsOccludedSegments: true, strokeColor, strokeWidth, zIndex,
      });
    const markers = (['Start', 'Ziel'] as const).map((label, i) =>
      new api.Marker3DElement({ position: point(route.line.coordinates.at(i === 0 ? 0 : -1)!), altitudeMode: 'CLAMP_TO_GROUND', label }));
    const overlays = [
      ...route.others.map((coordinates) => line(coordinates, palette.textSecondary, 2, 1)),
      ...(route.selected ? [line(route.selected.coordinates, palette[route.selected.hazard.severity], 8, 2)] : []),
      line(route.line.coordinates, '#142b26', 5, 3),
      line(route.line.coordinates, palette.route, 3, 4),
      ...route.intervals.map(({ coordinates, severity }) => line(coordinates, palette[severity], 4, 5)),
      ...markers,
    ];
    map.append(...overlays);
    return () => overlays.forEach((overlay) => overlay.remove());
  }, [view, props.route, props.theme]);

  useEffect(() => {
    if (!view || !props.selectedPosition) return;
    const marker = new view.api.Marker3DElement({ position: point(props.selectedPosition), altitudeMode: 'CLAMP_TO_GROUND',
      label: 'Ausgewählte Position', drawsWhenOccluded: true });
    view.map.append(marker);
    return () => marker.remove();
  }, [view, props.selectedPosition]);

  const coordinates = props.route.line.coordinates;
  useEffect(() => {
    if (!view || !props.slope) return;
    const controller = new AbortController();
    const overlays: google.maps.maps3d.Polygon3DElement[] = [];
    setSlopeStatus('loading');
    void stageSlopePatches(coordinates, props.theme, controller.signal).then((patches) => {
      if (controller.signal.aborted) return;
      for (const patch of patches) overlays.push(new view.api.Polygon3DElement({
        path: patch.path, altitudeMode: 'CLAMP_TO_GROUND', fillColor: patch.fill, strokeWidth: 0,
      }));
      view.map.append(...overlays);
      setSlopeStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setSlopeStatus('failed'); });
    return () => {
      controller.abort();
      overlays.forEach((polygon) => polygon.remove());
    };
  }, [view, props.slope, coordinates, props.theme]);

  return (
    <>
      <div ref={container} className="google-satellite-map" data-map-state="loading" data-map-provider="google-3d"
        role="region" aria-label="3D-Satellitenkarte von Google Maps" style={{ left: props.insets.left > 64 ? props.insets.left : 0 }} />
      {props.slope && slopeStatus === 'failed' &&
        <p className="panel basemap-notice" role="status">Steigungsdaten konnten für diese Etappe nicht geladen werden.</p>}
    </>
  );
}
