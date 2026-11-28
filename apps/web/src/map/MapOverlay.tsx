import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Readout } from '../panels/Readout.tsx';
import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { positionAt } from '@wander/contracts';
import { clamp, placeMarkers, type MeasuredLine } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import { CloseIcon, SeverityIcon } from '../ui/icons.tsx';
import { POI_LABEL, POI_PRIORITY, PoiIcon, offRouteText, poiFacts, poiKm, poiTitle, poiWebsite } from '../ui/poi.tsx';
import type { Poi } from '../tour/model.ts';
import { useSurface, type Insets } from './surface.ts';

/** Keeps an element on a geographic position as the map moves. */
function Anchored({ lngLat, className, children }: { lngLat: LngLat; className: string; children?: ReactNode }) {
  const surface = useSurface();
  const ref = useRef<HTMLDivElement>(null);
  const [lng, lat] = lngLat;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const place = () => {
      const point = surface.project([lng, lat]);
      element.style.transform = `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0)`;
    };
    place();
    return surface.subscribe(place);
  }, [surface, lng, lat]);

  return (
    <div ref={ref} className={`anchored ${className}`}>
      {children}
    </div>
  );
}

const CALLOUT_GAP = 20;
const EDGE = 8;

/** A panel next to a position that stays inside the space the panels leave free. */
function Callout({ lngLat, insets, children }: { lngLat: LngLat; insets: Insets; children: ReactNode }) {
  const surface = useSurface();
  const ref = useRef<HTMLDivElement>(null);
  const [lng, lat] = lngLat;

  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const place = () => {
      const point = surface.project([lng, lat]);
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const minX = insets.left + EDGE;
      const maxX = parent.clientWidth - insets.right - EDGE - width;
      const x = clamp(point.x - width / 2, minX, Math.max(minX, maxX));
      const minY = insets.top + EDGE;
      const maxY = parent.clientHeight - insets.bottom - EDGE - height;
      const above = point.y - CALLOUT_GAP - height;
      const below = point.y + CALLOUT_GAP;
      // Above the place when it fits, else below, else wherever more of it stays in the free space.
      const y = above >= minY ? above : below <= maxY ? below : clamp(above, minY, Math.max(minY, maxY));
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    };
    place();
    const unsubscribe = surface.subscribe(place);
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => {
      unsubscribe();
      observer.disconnect();
    };
  }, [surface, lng, lat, insets.top, insets.right, insets.bottom, insets.left]);

  return (
    <div ref={ref} className="anchored map-callout panel">
      {children}
    </div>
  );
}

/** Centre-to-centre distance markers need on screen so their pointer targets do not overlap. */
const MARKER_SPACING_PX = 58;

/** Metres of route per screen pixel at the current view; changes with zoom and with the free space. */
function useMetresPerPixel(line: MeasuredLine): number {
  const surface = useSurface();
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const measure = () => {
      let pixels = 0;
      let previous = surface.project(line.coordinates[0]!);
      for (let i = 1; i < line.coordinates.length; i++) {
        const next = surface.project(line.coordinates[i]!);
        pixels += Math.hypot(next.x - previous.x, next.y - previous.y);
        previous = next;
      }
      if (pixels <= 0) return;
      const next = line.totalM / pixels;
      // Panning changes nothing and small zoom steps are not worth a re-layout.
      setScale((current) => (current > 0 && Math.abs(next - current) / current < 0.08 ? current : next));
    };
    measure();
    return surface.subscribe(measure);
  }, [surface, line]);

  return scale;
}

/** Centre-to-centre distance place markers keep from each other and from hazard markers. */
const POI_SPACING_PX = 30;
/** Zoomed out further than this, only the places a hiker plans around are drawn. */
const OVERVIEW_M_PER_PX = 25;
const OVERVIEW_MAX_PRIORITY = POI_PRIORITY.peak;

/**
 * Places that fit on screen at the current zoom: higher-priority kinds win
 * where markers would overlap. The list "Entlang der Route" reaches all of them.
 */
function visiblePois(
  pois: readonly Poi[],
  project: (lngLat: LngLat) => { x: number; y: number },
  taken: readonly { x: number; y: number }[],
  metresPerPixel: number,
  selectedId: string | undefined,
): Poi[] {
  const overview = metresPerPixel > OVERVIEW_M_PER_PX;
  const ordered = [...pois].sort(
    (a, b) => Number(b.id === selectedId) - Number(a.id === selectedId) || POI_PRIORITY[a.kind] - POI_PRIORITY[b.kind] || a.offRouteM - b.offRouteM,
  );
  const placed = [...taken];
  const shown: Poi[] = [];
  for (const poi of ordered) {
    if (poi.id !== selectedId && overview && POI_PRIORITY[poi.kind] > OVERVIEW_MAX_PRIORITY) continue;
    const point = project(poi.position);
    if (poi.id !== selectedId && placed.some((other) => Math.hypot(other.x - point.x, other.y - point.y) < POI_SPACING_PX)) continue;
    placed.push(point);
    shown.push(poi);
  }
  return shown;
}

/** What the map says about one place, in the callout. */
function PoiReadout({ poi }: { poi: Poi }) {
  const website = poiWebsite(poi);
  return (
    <div className="poi-readout" data-testid="poi-readout">
      <p className="poi-readout-title">
        <PoiIcon kind={poi.kind} size={18} />
        <strong>{poiTitle(poi)}</strong>
      </p>
      <p className="poi-readout-where">
        {poiKm(poi.distanceM)} · {offRouteText(poi.offRouteM)}
      </p>
      {poiFacts(poi).map((fact) => (
        <p key={fact} className="poi-readout-fact">
          {fact}
        </p>
      ))}
      {website && (
        <p className="poi-readout-fact">
          <a href={website} target="_blank" rel="noreferrer noopener">
            Website
          </a>
        </p>
      )}
      <p className="poi-readout-source">Quelle: OpenStreetMap, nicht vor Ort geprüft</p>
    </div>
  );
}

export function MapOverlay({ line, insets }: { line: MeasuredLine; insets: Insets }) {
  const { tour, stage, selection, moment, dispatch } = useSelection();
  const surface = useSurface();
  // Re-spaced when the zoom changes; panning leaves screen distances as they are.
  const metresPerPixel = useMetresPerPixel(line);
  const anchors = useMemo(() => {
    const apart = (a: number, b: number) => {
      const p = surface.project(positionAt(stage, a));
      const q = surface.project(positionAt(stage, b));
      return Math.hypot(p.x - q.x, p.y - q.y);
    };
    return placeMarkers(stage.hazards, apart, metresPerPixel > 0 ? MARKER_SPACING_PX : 0, stage.distanceM / 150);
  }, [stage, surface, metresPerPixel]);
  const start = positionAt(stage, 0);
  const end = positionAt(stage, stage.distanceM);
  const selectedPoi = stage.pois.find((poi) => poi.id === selection.poiId) ?? null;
  const pois = useMemo(() => {
    if (stage.pois.length === 0 || metresPerPixel <= 0) return [];
    const taken = [start, end, ...stage.hazards.map((hazard) => positionAt(stage, anchors.get(hazard.id) ?? hazard.fromM))].map((p) => surface.project(p));
    // The start and end pins carry a name label below them; keep places off it.
    for (const pin of [start, end]) {
      const { x, y } = surface.project(pin);
      taken.push({ x, y: y + 22 }, { x: x - 24, y: y + 22 }, { x: x + 24, y: y + 22 });
    }
    return visiblePois(stage.pois, surface.project, taken, metresPerPixel, selection.poiId);
    // Start and end follow from the stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, surface, metresPerPixel, anchors, selection.poiId]);

  return (
    <div className="map-overlay">
      <Anchored lngLat={start} className="pin" key={`${stage.id}-start`}>
        <span className="pin-dot" data-end="start" data-testid="pin-start" />
        <span className="pin-label">{stage.from.name}</span>
      </Anchored>
      <Anchored lngLat={end} className="pin" key={`${stage.id}-end`}>
        <span className="pin-dot" data-end="end" data-testid="pin-end" />
        <span className="pin-label">{stage.to.name}</span>
      </Anchored>

      {stage.hazards.map((hazard, index) => {
        const selected = selection.hazardId === hazard.id;
        return (
          <Anchored key={hazard.id} lngLat={positionAt(stage, anchors.get(hazard.id) ?? hazard.fromM)} className="marker-anchor">
            <button
              type="button"
              className="hazard-marker"
              data-severity={hazard.severity}
              data-testid={`marker-${hazard.id}`}
              aria-pressed={selected}
              onClick={() => dispatch({ type: 'hazard', hazardId: hazard.id })}
            >
              <span className="hazard-marker-anchor" />
              <SeverityIcon severity={hazard.severity} size={16} />
              {/* The accessible name is the visible text plus hidden context, read in this order. */}
              <span className="hazard-marker-number">
                <span className="visually-hidden">Hinweis </span>
                {index + 1}
              </span>
              <span className="hazard-marker-label">{hazard.title}</span>
              <span className="visually-hidden">
                , {format.severityLabel[hazard.severity]}, {format.kmRange(hazard.fromM, hazard.toM)}
              </span>
            </button>
          </Anchored>
        );
      })}

      {pois.map((poi) => (
        <Anchored key={poi.id} lngLat={poi.position} className="poi-anchor">
          <button
            type="button"
            className="poi-marker"
            data-kind={poi.kind}
            data-testid={`poi-marker-${poi.id}`}
            aria-pressed={poi.id === selection.poiId}
            aria-label={`${poiTitle(poi)}${poi.name ? `, ${POI_LABEL[poi.kind]}` : ''}, ${poiKm(poi.distanceM)}`}
            title={poiTitle(poi)}
            onClick={() => dispatch({ type: 'poi', poiId: poi.id })}
          >
            <PoiIcon kind={poi.kind} size={15} />
          </button>
        </Anchored>
      ))}

      {selectedPoi && (
        <Callout lngLat={selectedPoi.position} insets={insets}>
          <PoiReadout poi={selectedPoi} />
          <button type="button" className="icon-button callout-close" aria-label="Ort schließen" onClick={() => dispatch({ type: 'poi', poiId: selectedPoi.id })}>
            <CloseIcon size={16} />
          </button>
        </Callout>
      )}

      {moment && (
        <>
          <Anchored lngLat={positionAt(stage, moment.distanceM)} className="position">
            <span className="position-dot" data-testid="position-dot" />
          </Anchored>
          {!selectedPoi && (
          <Callout lngLat={positionAt(stage, moment.distanceM)} insets={insets}>
            <Readout tour={tour} moment={moment} view="map" selectedHazardId={selection.hazardId} />
            <button type="button" className="icon-button callout-close" aria-label="Auswahl aufheben" onClick={() => dispatch({ type: 'clear' })}>
              <CloseIcon size={16} />
            </button>
          </Callout>
          )}
        </>
      )}
    </div>
  );
}
