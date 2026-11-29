import { useEffect, useRef, useState } from 'react';
import { colors, type ThemeName } from '@wander/theme';
import { Anchored, Callout } from '../../map/MapAnchors.tsx';
import { MapLocation } from '../../map/MapLocation.tsx';
import { startCreditsClosed } from '../../map/credits.ts';
import { deviceMarker } from '../../map/deviceMarker.ts';
import { useMapContextLost } from '../../map/MapGuard.tsx';
import { disposeMap, trackMap } from '../../map/registry.ts';
import { NO_FOCUS, placeFocus, showFrame, type MapFocus } from '../../map/focus.ts';
import { buildStyle as buildSharedStyle } from '../../map/style.ts';
import { outdoorLayers } from '../../map/offlineStyle.ts';
import { createEmitter, SurfaceContext, type Surface } from '../../map/surface.ts';
import { isPoiOverview, visiblePois } from '../../map/visiblePois.ts';
import type { LngLat } from '../../tour/model.ts';
import { CenterRouteIcon } from '../../ui/icons.tsx';
import { usePreferences } from '../../ui/hooks.ts';

import { addProtocol, AttributionControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import type { GeoJSONSource, GeoJSONSourceSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { readPackTile } from '../client.ts';
import type { Poi, Tour, TourFeatureCollection } from '@wander/contracts';

import type { MapDescriptor } from '../pack-documents.ts';
import { CloseIcon } from '../../ui/icons.tsx';
import { PoiMarker, PoiReadout } from '../../ui/poi.tsx';
import { routeBounds } from '../tour-distance.ts';
import { Callout as HazardCallout } from '../../map/MapAnchors.tsx';
import { HazardReadout, TrekPeaks, TrekPins } from '../../map/TrekMarkers.tsx';
import { hazardInfo, trekBoundaries, trekGeoJson, type TrekLandmark } from '../../map/trek.ts';
import { insertTrekHazards, TREK_HAZARD_HIT, TREK_SOURCE, trekHazards, trekOtherStages, trekSource } from '../../map/trekLayers.ts';

// Tiles are read from device storage on the page. Safari's service worker
// drops some of the map worker's tile requests ("internal error"), which left
// holes in a complete download.
setWorkerUrl(workerUrl);
addProtocol('wander-pack', async ({ url }, controller) => {
  const path = new URL(url);
  const data = await readPackTile(path.hostname, path.pathname.slice(1));
  controller.signal.throwIfAborted();
  return { data };
});
const tileUrl = (id: string, path: string) => `wander-pack://${id}/${path}`;

interface Props {
  tourId: string;
  tour: Tour;
  /** Stage lines, hazard stretches, waypoints and stops: the pack's route overlay. */
  overlay: TourFeatureCollection;
  descriptor?: MapDescriptor | undefined;
  online?: boolean;
  attribution: string[];
  /** Position highlighted from the profile. */
  marker: [number, number] | undefined;
  location?: [number, number] | undefined;
  /** The part of the tour an answer is about (field companion); drawn over the route and framed. */
  focus?: MapFocus | null | undefined;
  /** One finger moves the map; for a map that fills the screen and does not scroll with the page. */
  directGestures?: boolean;
  /** The whole trek when `tour` is one stage of it (field companion): all stages and their hazards are drawn. */
  whole?: Tour | null | undefined;
  /** The stage being walked; the others are drawn thinner. Unset: every stage is highlighted. */
  activeStageId?: string | null | undefined;
  /** Named peaks around the route, drawn as small triangles. */
  landmarks?: readonly TrekLandmark[] | undefined;
}

/** The trek drawn: the whole tour with the walked stage marked. */
const trekOf = (props: Props) => trekGeoJson(props.whole ?? props.tour, props.activeStageId ?? (props.whole ? props.tour.stages[0]?.id ?? null : null));

const emptyRoute = { line: { coordinates: [], at: [], totalM: 0 }, others: [], intervals: [], selected: null };

/** The stored source supplies the tiles; the common style supplies the cartography. */
function buildStyle(props: Props, theme: ThemeName, relief = false): StyleSpecification {
  const { tourId, overlay, descriptor, online, focus } = props;
  const c = colors[theme];
  const vector = descriptor?.basemap.format === 'vector';
  const shared = buildSharedStyle({ theme, basemap: vector ? 'simple' : 'topo', route: emptyRoute, contours: null });
  const basemap: SourceSpecification | undefined = descriptor ? {
    type: vector ? 'vector' : 'raster',
    tiles: [tileUrl(tourId, descriptor.basemap.tiles)],
    minzoom: descriptor.basemap.minzoom, maxzoom: descriptor.basemap.maxzoom, bounds: descriptor.bounds,
    ...(vector ? {} : { tileSize: descriptor.basemap.tileSize }),
  } : online ? shared.sources.topo : undefined;
  const baseId = vector ? 'basemap' : 'topo';
  // Without a glyph URL, MapLibre draws labels using local fonts.
  const baseLayers = shared.layers.filter((layer) => 'source' in layer && layer.source === baseId);
  // saved vector tiles get colours close to the online topo map (same tiles, same download size)
  const outdoor = vector ? outdoorLayers(theme) : null;
  const baseFills = outdoor?.fills ?? baseLayers.filter((entry) => entry.type !== 'symbol');
  const baseSymbols = outdoor?.symbols ?? baseLayers.filter((entry) => entry.type === 'symbol');
  const layer = (id: string) => shared.layers.find((entry) => entry.id === id) as Extract<LayerSpecification, { type: 'line' }>;
  // online over raster tiles, the named peaks come from the shared vector source (saved vector maps bring their own)
  const onlinePeaks = online && !vector && basemap ? shared.layers.filter((entry) => entry.id === 'peaks') : [];
  const dem = descriptor?.terrain && {
    type: 'raster-dem' as const,
    tiles: [tileUrl(tourId, descriptor.terrain.tiles)],
    tileSize: descriptor.terrain.tileSize,
    minzoom: descriptor.terrain.minzoom,
    maxzoom: descriptor.terrain.maxzoom,
    encoding: descriptor.terrain.encoding,
    bounds: descriptor.bounds,
  };
  return {
    version: 8,
    ...(onlinePeaks.length && shared.glyphs ? { glyphs: shared.glyphs } : {}),
    ...(dem && relief ? { terrain: { source: 'terrain', exaggeration: 1.3 } } : {}),
    sources: {
      ...(basemap ? { [baseId]: basemap } : {}),
      ...(onlinePeaks.length && shared.sources.basemap ? { basemap: shared.sources.basemap } : {}),
      // MapLibre wants separate sources for shading and for the 3D surface.
      ...(dem ? { hillshade: dem, terrain: dem } : {}),
      // Handed over as an object read from device storage, so the map's worker needs no network path of its own.
      tour: { type: 'geojson', data: overlay as unknown as GeoJSONSourceSpecification['data'] },
      [TREK_SOURCE]: trekSource(trekOf(props)),
      ...(focus !== undefined ? { focus: { type: 'geojson' as const, data: (focus?.data ?? NO_FOCUS) as unknown as GeoJSONSourceSpecification['data'] } } : {}),
    },
    layers: ((layers: LayerSpecification[]) => insertTrekHazards(focus !== undefined ? placeFocus(layers, theme) : layers, trekHazards(theme)))([
      { id: 'land', type: 'background', paint: { 'background-color': outdoor && basemap ? outdoor.land : c.land } },
      ...(basemap ? baseFills : []),
      ...(dem ? [{ id: 'hillshade', type: 'hillshade' as const, source: 'hillshade', paint: { 'hillshade-exaggeration': 0.3, 'hillshade-shadow-color': c.contour } }] : []),
      ...(basemap ? baseSymbols : []),
      ...onlinePeaks,
      trekOtherStages(theme),
      {
        id: 'route-casing',
        type: 'line',
        source: TREK_SOURCE,
        filter: ['all', ['==', ['get', 'trek'], 'stage'], ['==', ['get', 'active'], true]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: layer('route-casing').paint,
      },
      {
        id: 'route',
        type: 'line',
        source: TREK_SOURCE,
        filter: ['all', ['==', ['get', 'trek'], 'stage'], ['==', ['get', 'active'], true]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: layer('route-line').paint,
      },
      // hazard stretches of every stage go over the route and an answer's stretches (insertTrekHazards)
      {
        id: 'stops',
        type: 'circle',
        source: 'tour',
        filter: ['==', ['get', 'feature'], 'stop'],
        paint: { 'circle-radius': 5, 'circle-color': c.inspector, 'circle-stroke-color': c.textPrimary, 'circle-stroke-width': 2 },
      },
    ]),
  };
}

function pin(className: string, label: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = label;
  return element;
}

const POI_INSETS = { top: 0, left: 0, right: 0, bottom: 0 };

/** Room for the controls on top and at the right, and for the panels that lie over the map (field companion). */
function framePadding(map: MapLibreMap, cover: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>> = {}) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const top = Math.max(64, Math.min(cover.top ?? 0, height - 48 - 40));
  const left = Math.max(64, Math.min(cover.left ?? 0, width - 48 - 72));
  return {
    top,
    right: Math.max(72, Math.min(cover.right ?? 0, width - left - 48)),
    bottom: Math.max(40, Math.min(cover.bottom ?? 0, height - top - 48)),
    left,
  };
}

function OfflineMapPlaces({ map, surface, tour }: { map: MapLibreMap; surface: Surface; tour: Tour }) {
  const [view, setView] = useState<{ pois: Poi[]; overview: boolean }>({ pois: [], overview: false });
  const [selected, setSelected] = useState<string>();
  const selectedPoi = tour.pois?.find(({ id }) => id === selected);

  useEffect(() => {
    const update = () => {
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const candidates = (tour.pois ?? []).filter((poi) => {
        const { x, y } = surface.project(poi.position);
        return x >= 0 && x <= width && y >= 0 && y <= height;
      });
      const taken = [...tour.stages.map((stage) => stage.from.position), tour.stages.at(-1)!.to.position].map(surface.project);
      const metresPerPixel = 40_075_017 * Math.cos(map.getCenter().lat * Math.PI / 180) / (512 * 2 ** map.getZoom());
      setView({ pois: visiblePois(candidates, surface.project, taken, metresPerPixel, selected), overview: isPoiOverview(metresPerPixel) });
    };
    update();
    map.on('moveend', update);
    map.on('resize', update);
    return () => { map.off('moveend', update); map.off('resize', update); };
  }, [map, surface, selected, tour.pois, tour.stages]);

  useEffect(() => {
    const close = () => setSelected(undefined);
    map.on('click', close);
    return () => { map.off('click', close); };
  }, [map]);

  return (
    <SurfaceContext value={surface}>
      <div className="map-overlay">
        {view.pois.map((poi) => (
          <Anchored key={poi.id} lngLat={poi.position} className="poi-anchor">
            <PoiMarker poi={poi} compact={view.overview} selected={poi.id === selected} onClick={() => setSelected(poi.id === selected ? undefined : poi.id)} />
          </Anchored>
        ))}
        {selectedPoi && (
          <Callout lngLat={selectedPoi.position} insets={POI_INSETS}>
            <PoiReadout poi={selectedPoi} />
            <button type="button" className="icon-button callout-close" aria-label="Close place" onClick={() => setSelected(undefined)}>
              <CloseIcon size={16} />
            </button>
          </Callout>
        )}
      </div>
    </SurfaceContext>
  );
}

export function MapPanel(props: Props) {
  const { theme } = usePreferences();
  const renderedTheme = useRef(theme);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | undefined>(undefined);
  const markerRef = useRef<Marker | undefined>(undefined);
  const liveMarker = useRef<Marker | undefined>(undefined);
  const [state, setState] = useState<'loading' | 'ready' | 'unsupported'>('loading');
  const [failedTiles, setFailedTiles] = useState(0);
  const [relief, setRelief] = useState(false);
  const [surface, setSurface] = useState<Surface>();
  const [requestedPosition, setRequestedPosition] = useState<LngLat>();
  const [isBeyondDownload, setIsBeyondDownload] = useState(false);
  const { tour, descriptor, attribution, marker, location } = props;
  const trekTour = props.whole ?? tour;
  const multiStage = trekTour.stages.length > 1;
  const [hazardId, setHazardId] = useState<string>();
  const tappedHazard = hazardId ? hazardInfo(trekTour, hazardId) : null;
  const activeStage = props.whole || props.activeStageId
    ? trekTour.stages.findIndex((stage) => stage.id === (props.activeStageId ?? tour.stages[0]?.id)) + 1 || null
    : null;
  const devicePosition = location ?? requestedPosition;
  const contextLost = useMapContextLost();

  useEffect(() => {
    if (!container.current) return undefined;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: container.current,
        style: buildStyle(props, theme),
        bounds: routeBounds(tour),
        fitBoundsOptions: { padding: 48 },
        ...(descriptor ? { maxBounds: [[descriptor.bounds[0], descriptor.bounds[1]], [descriptor.bounds[2], descriptor.bounds[3]]],
          minZoom: descriptor.basemap.minzoom, maxZoom: descriptor.basemap.maxzoom + 1.5 } : {}),
        attributionControl: false,
        cooperativeGestures: !props.directGestures,
        locale: {
          'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + scroll to zoom',
          'CooperativeGesturesHandler.MacHelpText': '⌘ + scroll to zoom',
          'CooperativeGesturesHandler.MobileHelpText': 'Use two fingers to move the map',
        },
        dragRotate: false,
      });
    } catch {
      // No WebGL: the route, profile and conditions below stay readable.
      setState('unsupported');
      return undefined;
    }
    mapRef.current = map;
    trackMap(map);
    // Safari drops the context under memory pressure (model + map); the guard then offers a reload
    map.on('webglcontextlost', () => {
      if (mapRef.current === map) contextLost?.();
    });
    const emitter = createEmitter();
    setSurface({
      project: ([lng, lat]) => map.project([lng, lat]),
      subscribe: emitter.subscribe,
    });
    map.on('move', emitter.emit);
    map.on('resize', emitter.emit);
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new AttributionControl({ compact: true, customAttribution: attribution }), 'bottom-right');
    startCreditsClosed(map, container.current);
    map.on('error', (event) => {
      if ('sourceId' in event) setFailedTiles((count) => count + 1);
    });
    map.once('idle', () => setState('ready'));
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container.current);

    // Keep stage markers as HTML so they use the same styling as the map controls; a trek gets hut pins (TrekPins).
    if (!multiStage) {
      tour.stages.forEach((stage, index) => {
        new Marker({ element: pin('offline-map-pin', String(index + 1)), anchor: 'center' }).setLngLat(stage.from.position).addTo(map);
      });
      new Marker({ element: pin('offline-map-pin offline-map-pin--end', 'End'), anchor: 'center' }).setLngLat(tour.stages.at(-1)!.to.position).addTo(map);
    }
    // a tap on a hazard stretch (any stage) opens its explanation; elsewhere closes it
    map.on('click', (event) => {
      const hit = map.getLayer(TREK_HAZARD_HIT) ? map.queryRenderedFeatures(event.point, { layers: [TREK_HAZARD_HIT] })[0] : undefined;
      setHazardId(typeof hit?.properties?.['hazardId'] === 'string' ? hit.properties['hazardId'] : undefined);
    });

    return () => {
      observer.disconnect();
      mapRef.current = undefined;
      markerRef.current = undefined;
      liveMarker.current = undefined;
      disposeMap(map);
    };
    // The panel is remounted (keyed by pack version) when the tour changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || renderedTheme.current === theme) return;
    renderedTheme.current = theme;
    map.setStyle(buildStyle(props, theme, relief), { diff: true });
    // Other map changes are handled through the existing layer and pack lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (state === 'ready') map?.getSource<GeoJSONSource>('tour')?.setData(props.overlay as unknown as GeoJSONSourceSpecification['data']);
  }, [props.overlay, state]);

  // the walked stage can change without a new panel (a saved trek with its map)
  useEffect(() => {
    const map = mapRef.current;
    if (state === 'ready') map?.getSource<GeoJSONSource>(TREK_SOURCE)?.setData(trekOf(props) as unknown as GeoJSONSourceSpecification['data']);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.whole, props.activeStageId, tour, state]);

  useEffect(() => {
    const map = mapRef.current;
    const focus = props.focus;
    if (!map || state !== 'ready' || focus === undefined) return;
    map.getSource<GeoJSONSource>('focus')?.setData((focus?.data ?? NO_FOCUS) as unknown as GeoJSONSourceSpecification['data']);
    const frame = focus?.frame ?? [];
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500;
    const padding = framePadding(map, focus?.cover);
    showFrame(map, frame, padding, duration);
  }, [props.focus, state]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!marker) {
      markerRef.current?.remove();
      markerRef.current = undefined;
      return;
    }
    markerRef.current ??= new Marker({ element: pin('offline-map-pin offline-map-pin--cursor', ''), anchor: 'center' }).setLngLat(marker).addTo(map);
    markerRef.current.setLngLat(marker);
  }, [marker]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!devicePosition) {
      liveMarker.current?.remove();
      liveMarker.current = undefined;
      return;
    }
    const [longitude, latitude] = devicePosition;
    liveMarker.current ??= deviceMarker(devicePosition).addTo(map);
    liveMarker.current.setLngLat([longitude, latitude]);
  }, [devicePosition]);

  const toggleRelief = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !relief;
    map.setTerrain(next ? { source: 'terrain', exaggeration: 1.3 } : null);
    map.easeTo({ pitch: next ? 55 : 0, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600 });
    setRelief(next);
  };

  if (state === 'unsupported') {
    return (
      <p className="notice" role="status" data-testid="map-unsupported">
        The map cannot be drawn on this device (no WebGL). Route, profile and conditions are below.
      </p>
    );
  }

  return (
    <div className="offline-map" data-testid="map" data-map-state={state} data-failed-tiles={failedTiles}>
      <div ref={container} className="offline-map__canvas" role="region" aria-label={`Map of tour ${tour.title}`} />
      {state === 'ready' && surface && mapRef.current && <OfflineMapPlaces tour={tour} map={mapRef.current} surface={surface} />}
      {state === 'ready' && surface && (
        <SurfaceContext value={surface}>
          <div className="map-overlay trek-overlay">
            <TrekPeaks landmarks={props.landmarks} taken={trekBoundaries(trekTour).map((entry) => entry.position)} />
            {multiStage && <TrekPins boundaries={trekBoundaries(trekTour)} activeStage={activeStage} />}
            {tappedHazard && (
              <HazardCallout lngLat={tappedHazard.position} insets={POI_INSETS}>
                <HazardReadout info={tappedHazard} />
                <button type="button" className="icon-button callout-close" aria-label="Close hazard" onClick={() => setHazardId(undefined)}>
                  <CloseIcon size={16} />
                </button>
              </HazardCallout>
            )}
          </div>
        </SurfaceContext>
      )}
      {state === 'ready' && (
        <div className="offline-map__actions">
          {descriptor?.terrain && <button type="button" className="button offline-map__relief" aria-pressed={relief} onClick={toggleRelief} data-testid="relief">
            Terrain 3D
          </button>}
          <button type="button" className="icon-button panel offline-map__relief" aria-label="Centre route" title="Centre route" onClick={() => {
            const map = mapRef.current;
            if (!map) return;
            if (isBeyondDownload && descriptor) {
              const [west, south, east, north] = descriptor.bounds;
              map.setMaxBounds([[west, south], [east, north]]);
              setIsBeyondDownload(false);
            }
            map.fitBounds(routeBounds(tour), { padding: props.focus?.cover ? framePadding(map, props.focus.cover) : 48, duration: 0 });
          }}><CenterRouteIcon /></button>
        </div>
      )}
      <MapLocation onLocation={([longitude, latitude]) => {
        const map = mapRef.current;
        if (!map) return;
        setRequestedPosition([longitude, latitude]);
        const bounds = descriptor?.bounds;
        const isOutside = bounds && (longitude < bounds[0] || latitude < bounds[1] || longitude > bounds[2] || latitude > bounds[3]);
        if (isOutside) {
          map.setMaxBounds(null);
          setIsBeyondDownload(true);
        }
        map.easeTo({
          center: [longitude, latitude],
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450,
        });
        return isOutside ? 'Your location is outside the downloaded map.' : undefined;
      }} />
      {failedTiles > 0 ? (
        <p className="notice notice--caution offline-map__warning" role="status">
          {descriptor ? 'Some map tiles are missing on the device.' : 'Some map tiles could not be loaded.'}
        </p>
      ) : null}
    </div>
  );
}
