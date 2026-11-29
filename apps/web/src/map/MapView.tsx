import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ThemeName } from '@wander/theme';
import { useSelection } from '../state/SelectionProvider.tsx';
import { nearestOnLine, type Point } from '../tour/geometry.ts';
import { CenterRouteIcon, CloseIcon } from '../ui/icons.tsx';
import { useReducedMotion, type Basemap } from '../ui/hooks.ts';
import { satelliteTileJson } from './basemaps.ts';
import { FallbackMap } from './FallbackMap.tsx';
import { MapGuard } from './MapGuard.tsx';
import { useMapFocus } from './focus.ts';
import type { LngLat } from '../tour/model.ts';
import { MapLocation } from './MapLocation.tsx';
import { MapOverlay } from './MapOverlay.tsx';
import type { MapHandle } from './MapLibreMap.tsx';
import { routeParts } from './routeData.ts';
import { hitOtherStageHazard, trekBoundaries } from './trek.ts';
import { TrekPins } from './TrekMarkers.tsx';
import { SurfaceContext, type Insets, type Surface } from './surface.ts';
import { canUseWebGL, fallbackRequested } from './webgl.ts';
import { TerrainControls } from './terrain/TerrainControls.tsx';
import type { Camera } from './terrain/terrainStyle.ts';

// MapLibre is the bulk of the bundle; the plain map carries the route until it arrives.
const MapLibreMap = lazy(() => import('./MapLibreMap.tsx'));

/** Turns a failed chunk download or a render error in the WebGL map into the plain map. */
class MapBoundary extends Component<{ onError(reason: string): void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error.message);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** How close to the route a tap has to land, in pixels. Sized for a fingertip. */
const TAP_TOLERANCE_PX = 24;
const samePlace = (a: LngLat, b: LngLat) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

type Renderer = { kind: 'webgl' } | { kind: 'fallback'; reason: 'unsupported' | 'requested' | 'failed' };

export function MapView({ insets, theme, basemap, layerControl }: { insets: Insets; theme: ThemeName; basemap: Basemap; layerControl?: ReactNode }) {
  const { tour, stage, selection, dispatch } = useSelection();
  const reducedMotion = useReducedMotion();
  const focus = useMapFocus();
  const [renderer, setRenderer] = useState<Renderer>(() =>
    canUseWebGL() ? { kind: 'webgl' } : { kind: 'fallback', reason: fallbackRequested() ? 'requested' : 'unsupported' },
  );
  const [surface, setSurface] = useState<Surface | null>(null);
  const mapHandle = useRef<MapHandle>(null);
  const [devicePosition, setDevicePosition] = useState<LngLat>();
  const [camera, setCamera] = useState<Camera>('2d');
  const [slope, setSlope] = useState(false);
  const [terrainNotice, setTerrainNotice] = useState<string | null>(null);
  const chooseCamera = useCallback((next: Camera) => {
    setTerrainNotice(null);
    setCamera(next);
  }, []);
  // The notice covers part of a small map, so it steps aside after a while.
  useEffect(() => {
    if (!terrainNotice) return;
    const timer = window.setTimeout(() => setTerrainNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [terrainNotice]);
  const onCameraFallback = useCallback(() => {
    setCamera('2d');
    setTerrainNotice('3D was turned off because this device could not render it smoothly. 2D view and selection are restored.');
  }, []);

  const route = useMemo(() => routeParts(tour.stages, stage, selection.hazardId), [tour.stages, stage, selection.hazardId]);
  const [topoFailed, setTopoFailed] = useState(false);
  const [satelliteFailed, setSatelliteFailed] = useState(false);
  useEffect(() => {
    setTopoFailed(false);
    setSatelliteFailed(false);
  }, [basemap, stage.id]);
  const imageryMissing = basemap === 'aerial' && !satelliteTileJson;
  const imageryFailed = basemap === 'aerial' && satelliteFailed;
  const standard = topoFailed ? 'simple' : 'topo';
  const effectiveBasemap = imageryMissing || imageryFailed || basemap === 'topo' ? standard : basemap;
  const onBasemapError = useCallback((source: string) => {
    if (source === 'aerial') setSatelliteFailed(true);
    else if (source === 'topo') setTopoFailed(true);
  }, []);

  // The plain map hands over to the WebGL map when it has loaded; only the
  // renderer that is still current may clear the surface on its way out.
  const register = useCallback((next: Surface) => {
    setSurface(next);
    return () => setSurface((current) => (current === next ? null : current));
  }, []);

  const lineRef = useRef(route.line);
  const routeRef = useRef(route);
  routeRef.current = route;
  lineRef.current = route.line;
  const surfaceRef = useRef(surface);
  surfaceRef.current = surface;

  const onTap = useCallback(
    (point: Point) => {
      const current = surfaceRef.current;
      if (!current) return;
      const line = lineRef.current;
      const hit = nearestOnLine(line.coordinates.map(current.project), line.at, point);
      if (hit && hit.offsetPx <= TAP_TOLERANCE_PX) dispatch({ type: 'tap', distanceM: hit.distanceM });
      else {
        // a hazard stretch on another stage opens that stage with the hazard selected
        const other = routeRef.current.trek && hitOtherStageHazard(routeRef.current.trek, current.project, point, TAP_TOLERANCE_PX);
        if (other) {
          dispatch({ type: 'stage', stageId: other.stageId });
          dispatch({ type: 'hazard', hazardId: other.hazardId });
        }
      }
    },
    [dispatch],
  );

  const onFail = useCallback((reason: string) => {
    console.warn('[map] WebGL map could not start, showing the plain map:', reason);
    setRenderer({ kind: 'fallback', reason: 'failed' });
  }, []);

  // The plain-map notice takes the top of the free space; the route and the
  // callout are laid out below it.
  const noticeRef = useRef<HTMLDivElement>(null);
  const [noticeHeight, setNoticeHeight] = useState(0);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const showNotice = renderer.kind === 'fallback' && !noticeDismissed;
  useLayoutEffect(() => {
    const notice = noticeRef.current;
    if (!notice) {
      setNoticeHeight(0);
      return;
    }
    const measure = () => setNoticeHeight(notice.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(notice);
    return () => observer.disconnect();
  }, [showNotice]);

  const free = useMemo<Insets>(
    () => (noticeHeight > 0 ? { ...insets, top: insets.top + noticeHeight + 8 } : insets),
    [insets, noticeHeight],
  );

  const plain = <FallbackMap route={route} insets={free} register={register} onTap={onTap} devicePosition={devicePosition} />;

  return (
    <div className="map" data-renderer={renderer.kind} data-basemap={renderer.kind === 'webgl' ? effectiveBasemap : 'none'}>
      {renderer.kind === 'webgl' ? (
        <MapGuard frame="map-guard-fill">
        <MapBoundary onError={onFail}>
          <Suspense fallback={plain}>
            <MapLibreMap
              ref={mapHandle}
              route={route}
              stageId={stage.id}
              theme={theme}
              basemap={effectiveBasemap}
              onBasemapError={onBasemapError}
              insets={insets}
              reducedMotion={reducedMotion}
              camera={camera}
              slope={slope}
              onCameraFallback={onCameraFallback}
              register={register}
              onTap={onTap}
              onFail={onFail}
              focus={focus}
            />
          </Suspense>
        </MapBoundary>
        </MapGuard>
      ) : (
        plain
      )}

      {surface && (
        <SurfaceContext value={surface}>
          <MapOverlay line={route.line} insets={free} devicePosition={devicePosition} />
          {tour.stages.length > 1 && (
            <div className="map-overlay">
              <TrekPins boundaries={trekBoundaries({ stages: tour.stages, hazards: [] }).filter((pin) => !samePlace(pin.position, stage.from.position) && !samePlace(pin.position, stage.to.position))} />
            </div>
          )}
        </SurfaceContext>
      )}

      <div className="map-tools" role="group" aria-label="Map tools">
        {renderer.kind === 'webgl' && layerControl}
        {renderer.kind === 'webgl' && (
          <TerrainControls camera={camera} slope={slope} fallbackNotice={terrainNotice} onCamera={chooseCamera} onSlope={setSlope} />
        )}
        <MapLocation onLocation={(position) => {
          setDevicePosition(position);
          mapHandle.current?.showLocation(position);
        }} />
        {renderer.kind === 'webgl' && (
          <button type="button" className="icon-button panel show-route"
            aria-label="Centre route" title="Centre route" onClick={() => mapHandle.current?.showRoute()}>
            <CenterRouteIcon />
          </button>
        )}
      </div>

      {renderer.kind === 'webgl' && effectiveBasemap === 'aerial' && (
        <a className="maptiler-credit" href="https://www.maptiler.com/" target="_blank" rel="noreferrer">
          <img src="https://api.maptiler.com/resources/logo.svg" alt="MapTiler" width="100" />
        </a>
      )}

      {renderer.kind === 'webgl' && (imageryMissing || imageryFailed) && (
        <p className="panel basemap-notice" role="status" data-testid="basemap-notice">
          {imageryMissing ? 'Satellite imagery needs a MapTiler key. The map shows Topo.'
            : 'Satellite imagery could not load. The map shows Topo.'}
        </p>
      )}

      {renderer.kind === 'fallback' && showNotice && (
        <div ref={noticeRef} className="panel map-notice" data-testid="fallback-notice">
          <p role="status">
            <strong>Simplified map</strong> without terrain background
            {renderer.reason === 'requested' ? '' : ' (WebGL is not available here)'}. Route, hazards and elevation profile still work.
          </p>
          <button type="button" className="icon-button" aria-label="Close simplified map notice" onClick={() => setNoticeDismissed(true)}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
