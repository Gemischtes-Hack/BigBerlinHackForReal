import type { LngLat } from '../tour/model.ts';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import mlcontour from 'maplibre-contour';
import type { ThemeName } from '@wander/theme';
import { bounds, type Point } from '../tour/geometry.ts';
import type { Basemap } from '../ui/hooks.ts';
import { attachMetaDrag, isApplePlatform, type MetaDrag } from './cameraGestures.ts';
import { coveredInsets, NO_FOCUS, showFrame, withFocus, type MapFocus } from './focus.ts';
import type { RouteParts } from './routeData.ts';
import { CREDITS_INLINE_FROM_PX, startCreditsClosed } from './credits.ts';
import { buildStyle, SOURCES } from './style.ts';
import { withTrek } from './trekLayers.ts';
import { createEmitter, type Insets, type Surface } from './surface.ts';
import { useMapContextLost } from './MapGuard.tsx';
import { disposeMap, trackMap } from './registry.ts';
import { watchFrames } from './terrain/performance.ts';
import { LOADING_3D_HINT, OFFLINE_3D_HINT, routeBearing } from './terrain/camera.ts';
import './terrain/terrain.css';
import { loadSlopeTile, SLOPE_PROTOCOL, TERRAIN_SOURCE, withTerrain, type Camera } from './terrain/terrainStyle.ts';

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
  'AttributionControl.ToggleAttribution': 'Show or hide attribution',
  'AttributionControl.MapFeedback': 'Map feedback',
  'Map.Title': 'Map',
  'NavigationControl.ResetBearing': 'Face north and reset tilt; drag to rotate the map',
  'NavigationControl.ZoomIn': 'Zoom in',
  'NavigationControl.ZoomOut': 'Zoom out',
  'ScaleControl.Meters': 'm',
  'ScaleControl.Kilometers': 'km',
};

const ROUTE_MARGIN = 36;
const PITCH_3D = 60;
/** Steep enough to look along a valley or up at a face, as in other map apps. */
const MAX_PITCH_3D = 85;
const HINT_KEY = 'wander.hint3d';
const ARIA_2D = 'Topographic map of the stage. Arrow keys pan, plus and minus zoom.';
const ARIA_3D =
  'Topographic 3D map of the stage. Arrow keys pan, plus and minus zoom, Shift and arrow keys rotate and tilt the view.';

function hintSeen(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === 'seen';
  } catch {
    return false;
  }
}

function rememberHint() {
  try {
    window.localStorage.setItem(HINT_KEY, 'seen');
  } catch {
    /* Storage can be blocked; the hint then returns next visit. */
  }
}

/** Short and platform-specific: ⌘ on a Mac, Ctrl elsewhere, fingers on touch screens. */
function hintText(): string {
  if (window.matchMedia('(pointer: coarse)').matches) return 'Rotate and tilt: drag with two fingers';
  return `Rotate and tilt: ${isApplePlatform() ? '⌘' : 'Ctrl'} + drag or right mouse button`;
}
const CREDITS_ROOM_PX = 52;

export interface MapHandle {
  /** Bring the whole active stage back into the space the panels leave free. */
  showRoute(): void;
  showLocation(position: LngLat): void;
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
  onFail(reason: string): void;
  onBasemapError(source: string): void;
  /** The part of the tour a companion answer is about; drawn over the route and framed. */
  focus?: MapFocus | null | undefined;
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
  const { ref, route, stageId, theme, basemap, insets, reducedMotion, camera, slope, register, onTap, onFail } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMovedRef = useRef(false);
  const imagery = useRef({ loaded: false, failed: false });
  /** What the map's current style was built from, so unchanged inputs do not rebuild it. */
  const drawnRef = useRef<{ theme: ThemeName; basemap: Basemap; route: RouteParts; camera: Camera; slope: boolean } | null>(null);
  /** The 2D view to return to when 3D ends; cleared when a new stage comes into view. */
  const saved2dRef = useRef<{ center: maplibregl.LngLat; zoom: number } | null>(null);
  const metaDragRef = useRef<MetaDrag | null>(null);
  /** The turn-and-tilt hint shows in 3D until the user has turned the view once. */
  const [hint, setHint] = useState<string | null>(null);
  /** Whether the relief is still loading, or cannot load without a connection. */
  const [terrainHint, setTerrainHint] = useState<string | null>(null);
  const hintUsedRef = useRef(hintSeen());
  const markTurned = () => {
    if (!hintUsedRef.current) rememberHint();
    hintUsedRef.current = true;
    setHint(null);
  };
  // the hint covers labels: it goes after a few seconds, or with the first touch
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [hint]);
  const markTurnedRef = useRef(markTurned);
  markTurnedRef.current = markTurned;
  const focusRef = useRef(props.focus);
  focusRef.current = props.focus;
  const style = (input: { theme: ThemeName; basemap: Basemap; route: RouteParts; camera: Camera; slope: boolean }) =>
    withFocus(withTerrain(withTrek(buildStyle({ ...input, contours: CONTOURS }), input.route.trek, input.theme), { ...input, demTiles: CONTOURS.demTiles }), focusRef.current, input.theme);

  // Values the long-lived map callbacks read at call time.
  const contextLost = useMapContextLost();
  const latest = useRef({ route, insets, reducedMotion, onTap, onFail, onCameraFallback: props.onCameraFallback, onBasemapError: props.onBasemapError, contextLost });
  latest.current = { route, insets, reducedMotion, onTap, onFail, onCameraFallback: props.onCameraFallback, onBasemapError: props.onBasemapError, contextLost };

  const fit = (animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const [west, south, east, north] = bounds(latest.current.route.line.coordinates);
    userMovedRef.current = false;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: padding(map, latest.current.insets), maxZoom: 15.5, duration: animate && !latest.current.reducedMotion ? 600 : 0 },
    );
  };

  useImperativeHandle(ref, () => ({
    showRoute: () => fit(true),
    showLocation([longitude, latitude]) {
      const map = mapRef.current;
      if (!map) return;
      userMovedRef.current = true;
      map.easeTo({
        center: [longitude, latitude],
        padding: padding(map, latest.current.insets),
        duration: latest.current.reducedMotion ? 0 : 450,
      });
    },
  }));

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
        // Turning and tilting are switched on with 3D; pitchWithRotate lets
        // the same right-drag (or Ctrl+drag) do both once it is.
        dragRotate: false,
        pitchWithRotate: true,
        touchPitch: false,
        maxPitch: 0,
      });
    } catch (error) {
      latest.current.onFail(error instanceof Error ? error.message : String(error));
      return;
    }
    mapRef.current = map;
    trackMap(map);
    map.on('webglcontextlost', () => {
      if (mapRef.current === map) latest.current.contextLost?.();
    });
    drawnRef.current = { theme, basemap, route: latest.current.route, camera, slope };
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // The compass shows only in 3D (see styles.css); a click returns to north and flat.
    map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
    metaDragRef.current = attachMetaDrag(map, () => markTurnedRef.current());
    // Right-drag, Ctrl+drag and two-finger gestures from MapLibre count as use too.
    const turned = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) markTurnedRef.current();
    };
    map.on('rotatestart', turned);
    map.on('pitchstart', turned);
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 96, unit: 'metric' }), 'bottom-left');

    // The same credits are listed with the stage sources.
    startCreditsClosed(map, container);

    const canvas = map.getCanvas();
    canvas.setAttribute('aria-label', ARIA_2D);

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
    // Markers stand on the terrain: when its tiles arrive or it is switched,
    // the same place moves on screen without the camera moving.
    map.on('terrain', emitter.emit);
    map.on('idle', emitter.emit);

    map.on('click', (event) => latest.current.onTap({ x: event.point.x, y: event.point.y }));

    // Gestures, keys and the zoom buttons carry the event that caused them; our own fits do not.
    const moved = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent || userMovedRef.current) return;
      userMovedRef.current = true;
    };
    map.on('movestart', moved);

    map.on('sourcedata', (event) => {
      if (event.sourceId === 'aerial' && event.coord) imagery.current.loaded = true;
    });
    map.on('error', (event) => {
      if (!('sourceId' in event) || typeof event.sourceId !== 'string') return;
      if (event.sourceId === 'aerial') imagery.current.failed = true;
      else latest.current.onBasemapError(event.sourceId);
    });
    map.on('idle', () => {
      if (imagery.current.failed && !imagery.current.loaded) latest.current.onBasemapError('aerial');
    });
    map.once('load', () => container.setAttribute('data-map-state', 'ready'));

    fit(false);

    return () => {
      unregister();
      metaDragRef.current?.destroy();
      metaDragRef.current = null;
      mapRef.current = null;
      disposeMap(map);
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
    if (drawn?.basemap !== basemap) imagery.current = { loaded: false, failed: false };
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
      // Free camera: right-drag, Ctrl+drag and ⌘+drag turn and tilt,
      // two fingers turn and tilt on touch screens, Shift+arrows on the keyboard.
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.touchZoomRotate.enableRotation();
      map.keyboard.enableRotation();
      metaDragRef.current?.setEnabled(true);
      map.getCanvas().setAttribute('aria-label', ARIA_3D);
      if (!hintUsedRef.current) setHint(hintText());
      // Look along the stage, so it runs away from the viewer and the
      // mountains beside it rise into view.
      const bearing = routeBearing(latest.current.route.line.coordinates);
      let tilted = false;
      const tilt = () => {
        if (tilted) return;
        tilted = true;
        const flat = padding(map, latest.current.insets);
        // Tilted, the near end of the stage spreads towards the bottom edge;
        // keep it clear of the panel there.
        const free = map.getContainer().clientHeight - flat.top - flat.bottom;
        const room = { ...flat, bottom: flat.bottom + Math.max(0, free) * 0.2 };
        // A view the user chose is only tilted; otherwise the stage is framed
        // again in the space the panels leave, seen from its start.
        if (userMovedRef.current) {
          map.easeTo({ pitch: PITCH_3D, bearing, padding: room, duration });
          return;
        }
        const [west, south, east, north] = bounds(latest.current.route.line.coordinates);
        map.fitBounds(
          [
            [west, south],
            [east, north],
          ],
          { padding: room, maxZoom: 15.5, pitch: PITCH_3D, bearing, duration },
        );
      };
      /** True once elevation is drawn under the middle of the view. */
      const relief = () => {
        try {
          if (!map.getSource(TERRAIN_SOURCE) || !map.isSourceLoaded(TERRAIN_SOURCE)) return false;
        } catch {
          return false;
        }
        return Math.abs(map.queryTerrainElevation(map.getCenter()) ?? 0) > 0.5;
      };
      // Online the camera tilts at once and the relief rises as its tiles
      // come in. Offline it tilts only over relief that is really there;
      // a tilted flat map would pretend to be 3D.
      const check = () => {
        if (relief()) {
          setTerrainHint(null);
          tilt();
        } else if (navigator.onLine) {
          setTerrainHint(LOADING_3D_HINT);
          tilt();
        } else {
          setTerrainHint(tilted ? LOADING_3D_HINT : OFFLINE_3D_HINT);
        }
      };
      const online = () => {
        setTerrainHint(LOADING_3D_HINT);
        tilt();
      };
      if (navigator.onLine) tilt();
      setTerrainHint(LOADING_3D_HINT);
      map.on('idle', check);
      map.on('sourcedata', check);
      window.addEventListener('online', online);
      // An offline map with nothing to load may never report anything new.
      const settle = window.setTimeout(check, 3000);
      // Only interaction is timed: tile decoding while standing still is not
      // what makes a weak device feel slow.
      const stop = watchFrames(
        () => map.isMoving(),
        () => latest.current.onCameraFallback(),
      );
      return () => {
        stop();
        window.clearTimeout(settle);
        window.removeEventListener('online', online);
        map.off('idle', check);
        map.off('sourcedata', check);
        setTerrainHint(null);
      };
    }
    setHint(null);
    metaDragRef.current?.setEnabled(false);
    map.getCanvas().setAttribute('aria-label', ARIA_2D);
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

  // An answer's focus is drawn and framed clear of the panel that asked;
  // clearing it brings the stage back into view.
  const framedFocus = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    const focus = props.focus;
    if (!map || focus === undefined) return;
    const draw = () => map.getSource<maplibregl.GeoJSONSource>('focus')?.setData((focus?.data ?? NO_FOCUS) as unknown as maplibregl.GeoJSONSourceSpecification['data']);
    if (map.getSource('focus')) draw();
    else map.once('styledata', draw);
    const frame = focus?.frame ?? [];
    if (!frame.length) {
      if (framedFocus.current) fit(true);
      framedFocus.current = false;
      return;
    }
    framedFocus.current = true;
    userMovedRef.current = true;
    const duration = reducedMotion ? 0 : 500;
    const room = padding(map, coveredInsets(insets, focus?.cover));
    showFrame(map, frame, room, duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus]);

  return (
    <>
      <div ref={containerRef} className="map-canvas" data-map-state="loading" data-camera="2d" onPointerDown={() => setHint(null)} />
      {hint && (
        <p className="camera-hint" data-testid="camera-hint" role="status">
          {hint}
        </p>
      )}
      {terrainHint && (
        <p className="panel terrain-status" data-testid="terrain-status" data-state={terrainHint === OFFLINE_3D_HINT ? 'offline' : 'loading'} role="status">
          {terrainHint}
        </p>
      )}
    </>
  );
}
