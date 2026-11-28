import { useEffect, useRef, useState } from 'react';

import { addProtocol, AttributionControl, Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from 'maplibre-gl';
import type { GeoJSONSource, GeoJSONSourceSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { packAssetUrl, readPackTile } from '../client.ts';
import type { Tour, TourFeatureCollection } from '@wander/contracts';

import type { MapDescriptor } from '../pack-documents.ts';
import { offRouteText, poiFacts, poiTitle } from '../../ui/poi.tsx';
import { routeBounds } from '../tour-distance.ts';

// Published builds normally serve tiles through the worker. Vite development
// and the first page before worker activation can already read installed tiles.
setWorkerUrl(workerUrl);
addProtocol('wander-pack', async ({ url }, controller) => {
  const path = new URL(url);
  const data = await readPackTile(path.hostname, path.pathname.slice(1));
  controller.signal.throwIfAborted();
  return { data };
});
const tileUrl = (id: string, path: string) => navigator.serviceWorker?.controller
  ? packAssetUrl(id, path)
  : `wander-pack://${id}/${path}`;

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
}

/** Colours are the light-theme roles of docs/design.md; they move to packages/theme with the map workspace. */
function buildStyle({ tourId, overlay, descriptor, online }: Props): StyleSpecification {
  const vector = descriptor?.basemap.format === 'vector';
  const basemap: SourceSpecification | undefined = descriptor ? {
    type: vector ? 'vector' : 'raster',
    tiles: [tileUrl(tourId, descriptor.basemap.tiles)],
    minzoom: descriptor.basemap.minzoom, maxzoom: descriptor.basemap.maxzoom, bounds: descriptor.bounds,
    ...(vector ? {} : { tileSize: descriptor.basemap.tileSize }),
  } : online ? { type: 'raster', tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 17, attribution: '© OpenTopoMap, © OpenStreetMap contributors' } : undefined;
  const context: LayerSpecification[] = vector ? [
    { id: 'woods', type: 'fill', source: 'basemap', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'], paint: { 'fill-color': '#CAD7BF' } },
    { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': '#ACC8D2' } },
    { id: 'streams', type: 'line', source: 'basemap', 'source-layer': 'waterway', paint: { 'line-color': '#9EBBC5', 'line-width': 1 } },
    { id: 'roads', type: 'line', source: 'basemap', 'source-layer': 'transportation', filter: ['!=', ['get', 'class'], 'path'], paint: { 'line-color': '#F8F7EF', 'line-width': 1.5 } },
    { id: 'paths', type: 'line', source: 'basemap', 'source-layer': 'transportation', filter: ['==', ['get', 'class'], 'path'], paint: { 'line-color': '#707B67', 'line-width': 1, 'line-dasharray': [2, 2] } },
    { id: 'structures', type: 'fill', source: 'basemap', 'source-layer': 'building', paint: { 'fill-color': '#C7BEAA' } },
  ] : basemap ? [{ id: 'basemap', type: 'raster', source: 'basemap' }] : [];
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
    sources: {
      ...(basemap ? { basemap } : {}),
      // MapLibre wants separate sources for shading and for the 3D surface.
      ...(dem ? { hillshade: dem, terrain: dem } : {}),
      // Handed over as an object read from device storage, so the map's worker needs no network path of its own.
      tour: { type: 'geojson', data: overlay as unknown as GeoJSONSourceSpecification['data'] },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#E8EBDE' } },
      ...context,
      ...(dem ? [{ id: 'hillshade', type: 'hillshade' as const, source: 'hillshade', paint: { 'hillshade-exaggeration': 0.3, 'hillshade-shadow-color': '#506457' } }] : []),
      {
        id: 'route-casing',
        type: 'line',
        source: 'tour',
        filter: ['==', ['get', 'feature'], 'stage'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#FAFBF6', 'line-width': 4 },
      },
      {
        id: 'route',
        type: 'line',
        source: 'tour',
        filter: ['==', ['get', 'feature'], 'stage'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#1C6C50', 'line-width': 2.5 },
      },
      {
        id: 'hazards',
        type: 'line',
        source: 'tour',
        filter: ['==', ['get', 'feature'], 'hazard'],
        layout: { 'line-cap': 'butt' },
        paint: { 'line-color': ['match', ['get', 'severity'], 'hazard', '#BD3033', '#925300'], 'line-width': 6, 'line-dasharray': [1, 0.6] },
      },
      {
        id: 'stops',
        type: 'circle',
        source: 'tour',
        filter: ['==', ['get', 'feature'], 'stop'],
        paint: { 'circle-radius': 5, 'circle-color': '#FAFBF6', 'circle-stroke-color': '#17231E', 'circle-stroke-width': 2 },
      },
    ],
  };
}

function pin(className: string, label: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = label;
  return element;
}

export function MapPanel(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | undefined>(undefined);
  const markerRef = useRef<Marker | undefined>(undefined);
  const liveMarker = useRef<Marker | undefined>(undefined);
  const [state, setState] = useState<'loading' | 'ready' | 'unsupported'>('loading');
  const [failedTiles, setFailedTiles] = useState(0);
  const [relief, setRelief] = useState(false);
  const { tour, descriptor, attribution, marker, location } = props;

  useEffect(() => {
    if (!container.current) return undefined;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: container.current,
        style: buildStyle(props),
        bounds: routeBounds(tour),
        fitBoundsOptions: { padding: 48 },
        ...(descriptor ? { maxBounds: [[descriptor.bounds[0], descriptor.bounds[1]], [descriptor.bounds[2], descriptor.bounds[3]]],
          minZoom: descriptor.basemap.minzoom, maxZoom: descriptor.basemap.maxzoom + 1.5 } : {}),
        attributionControl: false,
        dragRotate: false,
      });
    } catch {
      // No WebGL: the route, profile and conditions below stay readable.
      setState('unsupported');
      return undefined;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new AttributionControl({ compact: true, customAttribution: attribution }), 'bottom-right');
    map.on('error', (event) => {
      if ('sourceId' in event) setFailedTiles((count) => count + 1);
    });
    map.once('idle', () => setState('ready'));
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container.current);

    // Labels are DOM markers: a text layer would need glyph files in every pack.
    tour.stages.forEach((stage, index) => {
      new Marker({ element: pin('offline-map-pin', String(index + 1)), anchor: 'center' }).setLngLat(stage.from.position).addTo(map);
    });
    new Marker({ element: pin('offline-map-pin offline-map-pin--end', 'Ziel'), anchor: 'center' }).setLngLat(tour.stages.at(-1)!.to.position).addTo(map);

    return () => {
      observer.disconnect();
      mapRef.current = undefined;
      markerRef.current = undefined;
      liveMarker.current = undefined;
      map.remove();
    };
    // The panel is remounted (keyed by pack version) when the tour changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (state === 'ready') map?.getSource<GeoJSONSource>('tour')?.setData(props.overlay as unknown as GeoJSONSourceSpecification['data']);
  }, [props.overlay, state]);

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
    if (!location) {
      liveMarker.current?.remove();
      liveMarker.current = undefined;
      return;
    }
    const element = pin('offline-map-pin offline-map-pin--location', '●');
    element.setAttribute('aria-label', 'Aktueller Standort');
    liveMarker.current ??= new Marker({ element, anchor: 'center' }).setLngLat(location).addTo(map);
    liveMarker.current.setLngLat(location);
  }, [location]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || state !== 'ready') return;
    const markers = (tour.pois ?? []).map((poi) => {
      const title = poiTitle(poi);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'offline-map-poi';
      button.textContent = '•';
      button.setAttribute('aria-label', title);
      const content = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = title;
      const facts = document.createElement('p');
      facts.textContent = [...poiFacts(poi), offRouteText(poi.offRouteM)].join(' · ');
      content.append(name, facts);
      const popup = new Popup({ offset: 18 }).setDOMContent(content);
      const marker = new Marker({ element: button, anchor: 'center' }).setLngLat(poi.position).addTo(map);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (popup.isOpen()) popup.remove();
        else popup.setLngLat(poi.position).addTo(map);
      });
      return { marker, popup };
    });
    return () => markers.forEach(({ marker, popup }) => { marker.remove(); popup.remove(); });
  }, [state, tour.pois]);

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
        Die Karte lässt sich auf diesem Gerät nicht zeichnen (WebGL fehlt). Route, Profil und Bedingungen stehen unten.
      </p>
    );
  }

  return (
    <div className="offline-map" data-testid="map" data-map-state={state} data-failed-tiles={failedTiles}>
      <div ref={container} className="offline-map__canvas" role="region" aria-label={`Karte der Tour ${tour.title}`} />
      {descriptor?.terrain && <button type="button" className="button offline-map__relief" aria-pressed={relief} onClick={toggleRelief} data-testid="relief">
        Gelände 3D
      </button>}
      {failedTiles > 0 ? (
        <p className="notice notice--caution offline-map__warning" role="status">
          {descriptor ? 'Einige Kartenkacheln fehlen auf dem Gerät.' : 'Einige Kartenkacheln konnten nicht geladen werden.'}
        </p>
      ) : null}
    </div>
  );
}
