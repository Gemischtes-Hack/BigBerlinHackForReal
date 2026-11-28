import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import mlcontour from 'maplibre-contour';
import type { ThemeName } from '@wander/theme';
import { bounds, type Point } from '../tour/geometry.ts';
import type { Basemap } from '../ui/hooks.ts';
import type { RouteParts } from './routeData.ts';
import { buildStyle, SOURCES } from './style.ts';
import { createEmitter, type Insets, type Surface } from './surface.ts';
import { watchFrames } from './terrain/performance.ts';
import { loadSlopeTile, SLOPE_PROTOCOL, withTerrain, type Camera } from './terrain/terrainStyle.ts';

// The bundler moves the worker next to the app chunks, so tell MapLibre where it is.
maplibregl.setWorkerUrl(workerUrl);

// Contour lines are computed in the browser from the same elevation tiles
// that shade the terrain, so they can take the theme's contour colour.
const elevation = new mlcontour.DemSource({
  url: SOURCES.elevation.tiles,
  encoding: 'terrarium',
  maxzoom: SOURCES.elevation.maxzoom,
  worker: true,
  cacheSize: 120,
  timeoutMs: 10_000,
});
elevation.setupMaplibre(maplibregl);

// Slope classes are coloured in the browser from the same keyless elevation tiles.
maplibregl.addProtocol(SLOPE_PROTOCOL, async (params, abort) => ({ data: await loadSlopeTile(params.url, abort.signal) }));

const CONTOURS = {
  demTiles: elevation.sharedDemProtocolUrl,
  contourTiles: elevation.contourProtocolUrl({
    // zoom: [minor, major] interval in metres
    thresholds: { 10: [200, 1000], 12: [100, 500], 13: [50, 200], 14: [20, 100] },
    contourLayer: 'contours',
    elevationKey: 'ele',
    levelKey: 'level',
  }),
};

const LOCALE = {
  'AttributionControl.ToggleAttribution': 'Quellenangaben ein- oder ausblenden',
  'AttributionControl.MapFeedback': 'Rückmeldung zur Karte',
  'Map.Title': 'Karte',
  'NavigationControl.ZoomIn': 'Hineinzoomen',
  'NavigationControl.ZoomOut': 'Herauszoomen',
  'ScaleControl.Meters': 'm',
  'ScaleControl.Kilometers': 'km',
};

const ROUTE_MARGIN = 36;
const PITCH_3D = 60;
const MAX_PITCH_3D = 75;
/** Narrower maps start with the credits behind the info button. */
const CREDITS_INLINE_FROM_PX = 640;
const CREDITS_ROOM_PX = 52;

export interface MapHandle {
  /** Bring the whole active stage back into the space the panels leave free. */
  showRoute(): void;
}

export interface MapLibreMapProps {
  ref?: Ref<MapHandle>;
  route: RouteParts;
  stageId: string;
  theme: ThemeName;
  basemap: Basemap;
  insets: Insets;
  reducedMotion: boolean;
  camera: Camera;
  slope: boolean;
  /** The 3D view could not keep up; the parent switches back to 2D. */
  onCameraFallback(): void;
  register(surface: Surface): () => void;
  onTap(point: Point): void;
  onUserMoved(moved: boolean): void;
  onFail(reason: string): void;
}

function padding(map: maplibregl.Map, insets: Insets) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  // Less breathing room where the free space is small, so the route keeps its size.
  const margin = Math.min(ROUTE_MARGIN, Math.max(20, (height - insets.top - insets.bottom) * 0.14));
  // On wide maps the credits are written out along the bottom of the free space; keep the route above them.
  const credits = width >= CREDITS_INLINE_FROM_PX ? CREDITS_ROOM_PX : 0;
  const wanted = {
    top: insets.top + margin,
    right: insets.right + margin,
    bottom: insets.bottom + margin + credits,
    left: insets.left + margin,
  };
  // MapLibre refuses a fit whose padding leaves no room; keep at least a strip free.
  const squeeze = (a: number, b: number, size: number) => {
    const free = size - 96;
    return a + b > free && a + b > 0 ? Math.max(0, free) / (a + b) : 1;
  };
  const kx = squeeze(wanted.left, wanted.right, width);
  const ky = squeeze(wanted.top, wanted.bottom, height);
  return { top: wanted.top * ky, right: wanted.right * kx, bottom: wanted.bottom * ky, left: wanted.left * kx };
}

export default function MapLibreMap(props: MapLibreMapProps) {
  const { ref, route, stageId, theme, basemap, insets, reducedMotion, camera, slope, register, onTap, onUserMoved, onFail } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMovedRef = useRef(false);
  /** What the map's current style was built from, so unchanged inputs do not rebuild it. */
  const drawnRef = useRef<{ theme: ThemeName; basemap: Basemap; route: RouteParts; camera: Camera; slope: boolean } | null>(null);
  /** The 2D view to return to when 3D ends; cleared when a new stage comes into view. */
  const saved2dRef = useRef<{ center: maplibregl.LngLat; zoom: number } | null>(null);
  const style = (input: { theme: ThemeName; basemap: Basemap; route: RouteParts; camera: Camera; slope: boolean }) =>
    withTerrain(buildStyle({ ...input, contours: CONTOURS }), { ...input, demTiles: CONTOURS.demTiles });

  // Values the long-lived map callbacks read at call time.
  const latest = useRef({ route, insets, reducedMotion, onTap, onUserMoved, onFail, onCameraFallback: props.onCameraFallback });
  latest.current = { route, insets, reducedMotion, onTap, onUserMoved, onFail, onCameraFallback: props.onCameraFallback };

  const fit = (animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const [west, south, east, north] = bounds(latest.current.route.line.coordinates);
    userMovedRef.current = false;
    latest.current.onUserMoved(false);
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: padding(map, latest.current.insets), maxZoom: 15.5, duration: animate && !latest.current.reducedMotion ? 600 : 0 },
    );
  };

  useImperativeHandle(ref, () => ({ showRoute: () => fit(true) }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: maplibregl.Map;
    try {
      const [west, south, east, north] = bounds(latest.current.route.line.coordinates);
      map = new maplibregl.Map({
        container,
        style: style({ theme, basemap, route: latest.current.route, camera, slope }),
        bounds: [
          [west, south],
          [east, north],
        ],
        fitBoundsOptions: { padding: ROUTE_MARGIN, maxZoom: 15.5 },
        attributionControl: { compact: true },
        locale: LOCALE,
        maxZoom: 18,
        minZoom: 8,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
      });
    } catch (error) {
      latest.current.onFail(error instanceof Error ? error.message : String(error));
      return;
    }
    mapRef.current = map;
    drawnRef.current = { theme, basemap, route: latest.current.route, camera, slope };
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 96, unit: 'metric' }), 'bottom-right');

    // MapLibre opens the compact credits once sources arrive and keeps them
    // open until the first drag. On a phone that covers the end of the route,
    // so they start behind the info button there; the same credits are listed
    // with the stage sources.
    if (container.clientWidth < CREDITS_INLINE_FROM_PX) {
      map.once('load', () => {
        const credits = container.querySelector('.maplibregl-ctrl-attrib');
        credits?.classList.remove('maplibregl-compact-show');
        credits?.removeAttribute('open');
      });
    }

    const canvas = map.getCanvas();
    canvas.setAttribute(
      'aria-label',
      'Topografische Karte der Etappe. Pfeiltasten verschieben den Ausschnitt, Plus und Minus zoomen.',
    );

    const emitter = createEmitter();
    const unregister = register({
      project: ([lng, lat]) => {
        const point = map.project([lng, lat]);
        return { x: point.x, y: point.y };
      },
      subscribe: emitter.subscribe,
    });
    map.on('move', emitter.emit);
    map.on('resize', emitter.emit);

    map.on('click', (event) => latest.current.onTap({ x: event.point.x, y: event.point.y }));

    // Gestures, keys and the zoom buttons carry the event that caused them; our own fits do not.
    const moved = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent || userMovedRef.current) return;
      userMovedRef.current = true;
      latest.current.onUserMoved(true);
    };
    map.on('movestart', moved);

    // A tile or glyph that fails to load must never take the route down with it.
    map.on('error', (event) => console.debug('[map]', event.error?.message ?? event));
    map.once('load', () => container.setAttribute('data-map-state', 'ready'));

    fit(false);

    return () => {
      unregister();
      mapRef.current = null;
      map.remove();
    };
    // The map is created once; later prop changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [register]);

  useEffect(() => {
    const map = mapRef.current;
    const drawn = drawnRef.current;
    if (
      !map ||
      (drawn && drawn.theme === theme && drawn.basemap === basemap && drawn.route === route && drawn.camera === camera && drawn.slope === slope)
    )
      return;
    drawnRef.current = { theme, basemap, route, camera, slope };
    map.setStyle(style({ theme, basemap, route, camera, slope }), { diff: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, basemap, route, camera, slope]);

  // 3D tilts the camera over the terrain and watches the frame rate; ending
  // 3D, by hand or because the device cannot keep up, returns to the 2D view
  // the user left. The selection lives outside the map and stays as it was.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const container = map.getContainer();
    container.setAttribute('data-camera', camera);
    const duration = reducedMotion ? 0 : 700;
    if (camera === '3d') {
      saved2dRef.current = { center: map.getCenter(), zoom: map.getZoom() };
      map.setMaxPitch(MAX_PITCH_3D);
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.touchZoomRotate.enableRotation();
      map.keyboard.enableRotation();
      map.easeTo({ pitch: PITCH_3D, duration });
      const stop = watchFrames(
        () => map.isMoving() || !map.areTilesLoaded(),
        () => latest.current.onCameraFallback(),
      );
      return stop;
    }
    map.dragRotate.disable();
    map.touchPitch.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    if (map.getPitch() === 0 && map.getBearing() === 0) {
      map.setMaxPitch(0);
      return;
    }
    const saved = saved2dRef.current;
    saved2dRef.current = null;
    map.once('moveend', () => map.setMaxPitch(0));
    map.easeTo({ ...(saved ?? {}), pitch: 0, bearing: 0, duration });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  // A new stage always comes into view. Panel changes re-fit the route unless
  // the user has chosen their own view, which is then only shifted clear.
  const previousStage = useRef(stageId);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const stageChanged = previousStage.current !== stageId;
    previousStage.current = stageId;
    if (stageChanged) saved2dRef.current = null;
    if (stageChanged || !userMovedRef.current) fit(true);
    else map.easeTo({ padding: padding(map, insets), duration: reducedMotion ? 0 : 300 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageId, insets.top, insets.right, insets.bottom, insets.left]);

  return <div ref={containerRef} className="map-canvas" data-map-state="loading" data-camera="2d" />;
}
