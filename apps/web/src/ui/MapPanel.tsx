import { useEffect, useRef, useState } from 'react';

import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { packAssetUrl } from '../offline/client.ts';
import type { MapDescriptor, ProvisionalTour } from '../offline/provisional-tour.ts';
import { hazardLine, routeBounds, stageSpans } from '../offline/tour-geometry.ts';

// The worker script is a build asset, so the service worker can serve it without a network.
setWorkerUrl(workerUrl);

interface Props {
  tourId: string;
  tour: ProvisionalTour;
  descriptor: MapDescriptor;
  attribution: string[];
  /** Position highlighted from the profile. */
  marker: [number, number] | undefined;
}

/** Colours are the light-theme roles of docs/design.md; they move to packages/theme with the map workspace. */
function buildStyle({ tourId, tour, descriptor }: Props): StyleSpecification {
  const spans = stageSpans(tour);
  const dem = {
    type: 'raster-dem' as const,
    tiles: [packAssetUrl(tourId, descriptor.terrain.tiles)],
    tileSize: descriptor.terrain.tileSize,
    minzoom: descriptor.terrain.minzoom,
    maxzoom: descriptor.terrain.maxzoom,
    encoding: descriptor.terrain.encoding,
    bounds: descriptor.bounds,
  };
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: [packAssetUrl(tourId, descriptor.basemap.tiles)],
        tileSize: descriptor.basemap.tileSize,
        minzoom: descriptor.basemap.minzoom,
        maxzoom: descriptor.basemap.maxzoom,
        bounds: descriptor.bounds,
      },
      // MapLibre wants separate sources for shading and for the 3D surface.
      hillshade: dem,
      terrain: dem,
      route: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: tour.stages.map((stage) => ({ type: 'Feature', properties: { stageId: stage.id }, geometry: stage.geometry })),
        },
      },
      hazards: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: spans.flatMap((span) =>
            span.stage.hazards.map((hazard) => ({
              type: 'Feature' as const,
              properties: { hazardId: hazard.id, severity: hazard.severity },
              geometry: { type: 'LineString' as const, coordinates: hazardLine(span, hazard) },
            })),
          ),
        },
      },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#E8EBDE' } },
      { id: 'basemap', type: 'raster', source: 'basemap' },
      { id: 'hillshade', type: 'hillshade', source: 'hillshade', paint: { 'hillshade-exaggeration': 0.3, 'hillshade-shadow-color': '#506457' } },
      { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FAFBF6', 'line-width': 8 } },
      { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1C6C50', 'line-width': 4 } },
      {
        id: 'hazards',
        type: 'line',
        source: 'hazards',
        layout: { 'line-cap': 'butt' },
        paint: { 'line-color': ['match', ['get', 'severity'], 'hazard', '#BD3033', '#925300'], 'line-width': 6, 'line-dasharray': [1, 0.6] },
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
  const [state, setState] = useState<'loading' | 'ready' | 'unsupported'>('loading');
  const [failedTiles, setFailedTiles] = useState(0);
  const [relief, setRelief] = useState(false);
  const { tour, descriptor, attribution, marker } = props;

  useEffect(() => {
    if (!container.current) return undefined;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: container.current,
        style: buildStyle(props),
        bounds: routeBounds(tour),
        fitBoundsOptions: { padding: 48 },
        maxBounds: [
          [descriptor.bounds[0], descriptor.bounds[1]],
          [descriptor.bounds[2], descriptor.bounds[3]],
        ],
        minZoom: descriptor.basemap.minzoom,
        maxZoom: descriptor.basemap.maxzoom + 1.5,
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

    tour.stages.forEach((stage, index) => {
      const first = stage.geometry.coordinates[0]!;
      new Marker({ element: pin('map-pin', String(index + 1)), anchor: 'center' }).setLngLat(first).addTo(map);
    });
    const end = tour.stages.at(-1)!.geometry.coordinates.at(-1)!;
    new Marker({ element: pin('map-pin map-pin--end', 'Ziel'), anchor: 'center' }).setLngLat(end).addTo(map);

    return () => {
      mapRef.current = undefined;
      markerRef.current = undefined;
      map.remove();
    };
    // The panel is remounted (keyed by pack version) when the tour changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!marker) {
      markerRef.current?.remove();
      markerRef.current = undefined;
      return;
    }
    markerRef.current ??= new Marker({ element: pin('map-pin map-pin--cursor', ''), anchor: 'center' }).setLngLat(marker).addTo(map);
    markerRef.current.setLngLat(marker);
  }, [marker]);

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
    <div className="map" data-testid="map" data-map-state={state} data-failed-tiles={failedTiles}>
      <div ref={container} className="map__canvas" role="region" aria-label={`Karte der Tour ${tour.title}`} />
      <button type="button" className="button map__relief" aria-pressed={relief} onClick={toggleRelief} data-testid="relief">
        Gelände 3D
      </button>
      {failedTiles > 0 ? (
        <p className="notice notice--caution map__warning" role="status">
          Einige Kartenkacheln fehlen auf dem Gerät.
        </p>
      ) : null}
    </div>
  );
}
