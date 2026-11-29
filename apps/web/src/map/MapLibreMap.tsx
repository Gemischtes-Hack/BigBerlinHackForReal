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
import { bounds as frameBounds, coveredInsets, NO_FOCUS, withFocus, type MapFocus } from './focus.ts';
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
  'NavigationControl.ResetBearing': 'Nach Norden ausrichten und Neigung zurücksetzen; ziehen dreht die Karte',
  'NavigationControl.ZoomIn': 'Hineinzoomen',
  'NavigationControl.ZoomOut': 'Herauszoomen',
  'ScaleControl.Meters': 'm',
  'ScaleControl.Kilometers': 'km',
};

const ROUTE_MARGIN = 36;
const PITCH_3D = 60;
/** Steep enough to look along a valley or up at a face, as in other map apps. */
const MAX_PITCH_3D = 85;
const HINT_KEY = 'wander.hint3d';
const ARIA_2D = 'Topografische Karte der Etappe. Pfeiltasten verschieben den Ausschnitt, Plus und Minus zoomen.';
const ARIA_3D =
  'Topografische 3D-Karte der Etappe. Pfeiltasten verschieben den Ausschnitt, Plus und Minus zoomen, Umschalt und Pfeiltasten drehen und neigen die Ansicht.';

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

/** Short and platform-specific: ⌘ on a Mac, Strg elsewhere, fingers on touch screens. */
function hintText(): string {
  if (window.matchMedia('(pointer: coarse)').matches) return 'Ansicht drehen und neigen: mit zwei Fingern ziehen';
  return `Ansicht drehen und neigen: ${isApplePlatform() ? '⌘' : 'Strg'} + Ziehen oder rechte Maustaste`;
}
/** Narrower maps start with the credits behind the info button. */
const CREDITS_INLINE_FROM_PX = 640;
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
  const hintUsedRef = useRef(hintSeen());
  const markTurned = () => {
    if (!hintUsedRef.current) rememberHint();
    hintUsedRef.current = true;
    setHint(null);
  };
  const markTurnedRef = useRef(markTurned);
  markTurnedRef.current = markTurned;
  const focusRef = useRef(props.focus);
  focusRef.current = props.focus;
  const style = (input: { theme: ThemeName; basemap: Basemap; route: RouteParts; camera: Camera; slope: boolean }) =>
    withFocus(withTerrain(buildStyle({ ...input, contours: CONTOURS }), { ...input, demTiles: CONTOURS.demTiles }), focusRef.current, input.theme);

  // Values the long-lived map callbacks read at call time.
  const latest = useRef({ route, insets, reducedMotion, onTap, onFail, onCameraFallback: props.onCameraFallback, onBasemapError: props.onBasemapError });
  latest.current = { route, insets, reducedMotion, onTap, onFail, onCameraFallback: props.onCameraFallback, onBasemapError: props.onBasemapError };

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
      map.easeTo({ pitch: PITCH_3D, duration });
      const stop = watchFrames(
        () => map.isMoving() || !map.areTilesLoaded(),
        () => latest.current.onCameraFallback(),
      );
      return stop;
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
    if (frame.length > 1) map.fitBounds(frameBounds(frame), { padding: room, maxZoom: 15, duration });
    else map.easeTo({ center: [frame[0]![0], frame[0]![1]], zoom: 14, padding: room, duration });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focus]);

  return (
    <>
      <div ref={containerRef} className="map-canvas" data-map-state="loading" data-camera="2d" />
      {hint && (
        <p className="camera-hint" data-testid="camera-hint" role="status">
          {hint}
        </p>
      )}
    </>
  );
}
