import { positionAt } from '@wander/contracts';
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ThemeName } from '@wander/theme';
import { useSelection } from '../state/SelectionProvider.tsx';
import { nearestOnLine, type Point } from '../tour/geometry.ts';
import { CloseIcon, TargetIcon } from '../ui/icons.tsx';
import { useReducedMotion, type Basemap } from '../ui/hooks.ts';
import { customSatellite, googleSatelliteKey } from './basemaps.ts';
import { FallbackMap } from './FallbackMap.tsx';
import { MapOverlay } from './MapOverlay.tsx';
import type { MapHandle } from './MapLibreMap.tsx';
import { routeParts } from './routeData.ts';
import { SurfaceContext, type Insets, type Surface } from './surface.ts';
import { canUseWebGL, fallbackRequested } from './webgl.ts';
import { TerrainControls } from './terrain/TerrainControls.tsx';
import type { Camera } from './terrain/terrainStyle.ts';

// MapLibre is the bulk of the bundle; the plain map carries the route until it arrives.
const MapLibreMap = lazy(() => import('./MapLibreMap.tsx'));
const GoogleSatelliteMap = lazy(() => import('./GoogleSatelliteMap.tsx'));
const GoogleSatelliteTerrain = lazy(() => import('./GoogleSatelliteTerrain.tsx'));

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

type Renderer = { kind: 'webgl' } | { kind: 'fallback'; reason: 'unsupported' | 'requested' | 'failed' };

export function MapView({ insets, theme, basemap }: { insets: Insets; theme: ThemeName; basemap: Basemap }) {
  const { tour, stage, selection, dispatch } = useSelection();
  const reducedMotion = useReducedMotion();
  const [renderer, setRenderer] = useState<Renderer>(() =>
    canUseWebGL() ? { kind: 'webgl' } : { kind: 'fallback', reason: fallbackRequested() ? 'requested' : 'unsupported' },
  );
  const [surface, setSurface] = useState<Surface | null>(null);
  const [userMoved, setUserMoved] = useState(false);
  const mapHandle = useRef<MapHandle>(null);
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
    setTerrainNotice('3D wurde beendet, weil das Gerät nicht flüssig darstellt. 2D-Ansicht und Auswahl sind wiederhergestellt.');
  }, []);

  const route = useMemo(() => routeParts(tour.stages, stage, selection.hazardId), [tour.stages, stage, selection.hazardId]);
  const [topoFailed, setTopoFailed] = useState(false);
  const [satelliteFailed, setSatelliteFailed] = useState(false);
  useEffect(() => {
    setTopoFailed(false);
    setSatelliteFailed(false);
  }, [basemap, stage.id]);
  const imageryMissing = basemap === 'aerial' && !googleSatelliteKey && !customSatellite;
  const imageryFailed = basemap === 'aerial' && satelliteFailed;
  const standard = topoFailed ? 'simple' : 'topo';
  const effectiveBasemap = imageryMissing || imageryFailed || basemap === 'topo' ? standard : basemap;
  const onGoogleTerrainError = useCallback(() => {
    setCamera('2d');
    setTerrainNotice('Das 3D-Satellitengelände konnte nicht geladen werden. Die Karte zeigt Satellit in 2D.');
  }, []);
  const useGoogle = effectiveBasemap === 'aerial' && Boolean(googleSatelliteKey);
  const useGoogleTerrain = useGoogle && camera === '3d';
  const selectedPosition = useMemo(() => {
    if (selection.distanceM === null) return null;
    const [lng, lat] = positionAt(stage, selection.distanceM);
    return [lng, lat] as const;
  }, [stage, selection.distanceM]);
  const onDistance = useCallback((distanceM: number) => dispatch({ type: 'tap', distanceM }), [dispatch]);
  const onGoogleError = useCallback(() => setSatelliteFailed(true), []);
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

  const plain = <FallbackMap route={route} insets={free} register={register} onTap={onTap} />;

  return (
    <div className="map" data-renderer={renderer.kind} data-basemap={renderer.kind === 'webgl' ? effectiveBasemap : 'none'}>
      {renderer.kind === 'webgl' ? (
        <MapBoundary key={useGoogleTerrain ? 'google-3d' : useGoogle ? 'google' : 'standard'} onError={useGoogleTerrain ? onGoogleTerrainError : useGoogle ? onGoogleError : onFail}>
          <Suspense fallback={plain}>
          {useGoogleTerrain ? <GoogleSatelliteTerrain ref={mapHandle} route={route} stageId={stage.id} theme={theme} insets={insets}
            elevationM={stage.profile[Math.floor(stage.profile.length / 2)]?.elevationM ?? 0}
            selectedPosition={selectedPosition} onDistance={onDistance} slope={slope} onFail={onGoogleTerrainError} />
            : useGoogle ? <GoogleSatelliteMap ref={mapHandle} route={route} stageId={stage.id} theme={theme} insets={insets} slope={slope}
            register={register} onTap={onTap} onUserMoved={setUserMoved} onFail={onGoogleError} /> : <MapLibreMap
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
            onUserMoved={setUserMoved}
            onFail={onFail}
          />}
          </Suspense>
        </MapBoundary>
      ) : (
        plain
      )}

      {surface && !useGoogleTerrain && (
        <SurfaceContext value={surface}>
          <MapOverlay line={route.line} insets={free} />
        </SurfaceContext>
      )}

      {renderer.kind === 'webgl' && (
        <TerrainControls camera={camera} slope={slope} coarseSlope={useGoogleTerrain} fallbackNotice={terrainNotice} onCamera={chooseCamera} onSlope={setSlope} />
      )}

      {renderer.kind === 'webgl' && useGoogle && !tour.synthetic && (
        <p className="panel satellite-route-credit">Routing provided by BRouter</p>
      )}

      {renderer.kind === 'webgl' && (imageryMissing || imageryFailed) && (
        <p className="panel basemap-notice" role="status" data-testid="basemap-notice">
          {imageryMissing ? 'Für Satellitenbilder ist ein Kartenanbieter nötig. Die Karte zeigt Einfach.'
            : 'Satellitenbilder konnten nicht geladen werden. Die Karte zeigt Einfach.'}
        </p>
      )}

      {renderer.kind === 'webgl' && userMoved && (
        <button type="button" className="panel show-route" onClick={() => mapHandle.current?.showRoute()}>
          <TargetIcon size={18} />
          Route zeigen
        </button>
      )}

      {renderer.kind === 'fallback' && showNotice && (
        <div ref={noticeRef} className="panel map-notice" data-testid="fallback-notice">
          <p role="status">
            <strong>Vereinfachte Karte</strong> ohne Geländehintergrund
            {renderer.reason === 'requested' ? '' : ' (WebGL ist hier nicht verfügbar)'}. Route, Hinweise und Höhenprofil bleiben nutzbar.
          </p>
          <button type="button" className="icon-button" aria-label="Hinweis zur vereinfachten Karte schließen" onClick={() => setNoticeDismissed(true)}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
