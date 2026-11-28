import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { colors, type ThemeName } from '@wander/theme';
import { bounds, type Point } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import { googleSatelliteKey } from './basemaps.ts';
import type { MapHandle } from './MapLibreMap.tsx';
import type { RouteParts } from './routeData.ts';
import { createEmitter, type Insets, type Surface } from './surface.ts';

type GoogleWindow = Window & {
  wanderGoogleMapsReady?: () => void;
  gm_authFailure?: () => void;
};

const authFailures = new Set<() => void>();
let sdk: Promise<typeof google.maps> | undefined;

function loadMaps(): Promise<typeof google.maps> {
  if (sdk) return sdk;
  if (typeof google !== 'undefined' && google.maps?.Map) return Promise.resolve(google.maps);
  const browser = window as GoogleWindow;
  sdk = new Promise<typeof google.maps>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => fail(), 9000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      delete browser.wanderGoogleMapsReady;
      reject(new Error('Google Maps konnte nicht geladen werden.'));
    };
    browser.wanderGoogleMapsReady = () => {
      window.clearTimeout(timer);
      delete browser.wanderGoogleMapsReady;
      resolve(google.maps);
    };
    browser.gm_authFailure = () => {
      for (const onFailure of authFailures) onFailure();
      fail();
    };
    script.async = true;
    script.onerror = fail;
    const query = new URLSearchParams({
      key: googleSatelliteKey, loading: 'async', callback: 'wanderGoogleMapsReady',
      v: 'quarterly', language: 'de', auth_referrer_policy: 'origin',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    document.head.append(script);
  }).catch((error: unknown) => {
    sdk = undefined;
    throw error;
  });
  return sdk;
}

interface Props {
  ref: Ref<MapHandle>;
  route: RouteParts;
  stageId: string;
  theme: ThemeName;
  insets: Insets;
  register(surface: Surface): () => void;
  onTap(point: Point): void;
  onUserMoved(moved: boolean): void;
  onFail(): void;
}

const latLng = ([lng, lat]: LngLat) => ({ lat, lng });

export default function GoogleSatelliteMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const current = useRef<{ map: google.maps.Map; lines: google.maps.Polyline[]; maps: typeof google.maps }>(null);
  const latest = useRef(props);
  latest.current = props;
  const fit = useRef<() => void>(() => {});

  useImperativeHandle(props.ref, () => ({ showRoute: () => fit.current() }), []);

  const drawRoute = () => {
    if (!current.current) return;
    const { map, maps, lines } = current.current;
    const { route, theme } = latest.current;
    const palette = colors[theme];
    for (const line of lines.splice(0)) line.setMap(null);
    const line = (coords: readonly LngLat[], strokeColor: string, strokeWeight: number, zIndex: number, strokeOpacity = 1) => {
      lines.push(new maps.Polyline({ map, path: coords.map(latLng), clickable: false, strokeColor, strokeWeight, strokeOpacity, zIndex }));
    };
    route.others.forEach((coordinates) => line(coordinates, palette.textPrimary, 2, 0, 0.65));
    if (route.selected) line(route.selected.coordinates, palette[route.selected.hazard.severity], 8, 1, 0.6);
    line(route.line.coordinates, '#142b26', 4.5, 2, 0.9);
    line(route.line.coordinates, palette.route, 2.5, 3);
    route.intervals.forEach(({ coordinates, severity }) => line(coordinates, palette[severity], 3, 4));
  };
  const drawRouteRef = useRef(drawRoute);
  drawRouteRef.current = drawRoute;

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let live = true;
    let detach: (() => void) | undefined;
    const fail = () => { if (live) latest.current.onFail(); };
    authFailures.add(fail);

    void loadMaps().then((maps) => {
      if (!live) return;
      const map = new maps.Map(element, {
        mapTypeId: maps.MapTypeId.SATELLITE,
        center: latLng(latest.current.route.line.coordinates[0]!),
        zoom: 13, tilt: 0, heading: 0, disableDefaultUI: true, zoomControl: true,
        keyboardShortcuts: true, gestureHandling: 'greedy', clickableIcons: false,
      });
      current.current = { map, lines: [], maps };
      const emitter = createEmitter();
      let unregister: (() => void) | undefined;
      const overlay = new maps.OverlayView();
      const project: Surface['project'] = ([lng, lat]) => {
        const point = overlay.getProjection()?.fromLatLngToContainerPixel(new maps.LatLng(lat, lng));
        return point ? { x: point.x + element.offsetLeft, y: point.y + element.offsetTop } : { x: -10000, y: -10000 };
      };
      overlay.onAdd = () => {};
      overlay.draw = () => {
        unregister ??= latest.current.register({ project, subscribe: emitter.subscribe });
        emitter.emit();
      };
      overlay.onRemove = () => unregister?.();
      overlay.setMap(map);

      const loadTimeout = window.setTimeout(fail, 13_000);
      let moved = false;
      fit.current = () => {
        const { route, insets, onUserMoved } = latest.current;
        const [west, south, east, north] = bounds(route.line.coordinates);
        const top = Math.min(insets.top + 24, Math.max(0, element.clientHeight - 100));
        map.fitBounds({ west, south, east, north }, { top, bottom: 36, left: 24, right: 48 });
        moved = false;
        onUserMoved(false);
      };
      const listeners = [
        map.addListener('tilesloaded', () => {
          window.clearTimeout(loadTimeout);
          element.dataset['mapState'] = 'ready';
        }),
        map.addListener('click', (event: google.maps.MapMouseEvent) => {
          if (event.latLng) latest.current.onTap(project([event.latLng.lng(), event.latLng.lat()]));
        }),
        map.addListener('dragstart', () => {
          moved = true;
          latest.current.onUserMoved(true);
        }),
      ];
      const resize = new ResizeObserver(() => { if (!moved) fit.current(); });
      resize.observe(element);
      detach = () => {
        window.clearTimeout(loadTimeout);
        resize.disconnect();
        listeners.forEach((listener) => listener.remove());
        overlay.setMap(null);
        current.current?.lines.forEach((line) => line.setMap(null));
        current.current = null;
        fit.current = () => {};
        element.replaceChildren();
      };
      drawRouteRef.current();
      fit.current();
    }).catch(fail);
    return () => {
      live = false;
      authFailures.delete(fail);
      detach?.();
    };
  }, []);

  useEffect(() => drawRouteRef.current(), [props.route, props.theme]);
  useEffect(() => { fit.current(); }, [props.stageId]);

  return <div ref={container} className="google-satellite-map"
    data-map-state="loading" data-map-provider="google" aria-label="Satellitenkarte von Google Maps" role="region"
    style={{ left: props.insets.left > 64 ? props.insets.left : 0 }} />;
}
