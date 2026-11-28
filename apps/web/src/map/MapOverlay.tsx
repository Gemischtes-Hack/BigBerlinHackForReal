import { useEffect, useMemo, useState } from 'react';
import { Readout } from '../panels/Readout.tsx';
import { useSelection } from '../state/SelectionProvider.tsx';
import * as format from '../tour/format.ts';
import { positionAt } from '@wander/contracts';
import { placeMarkers, type MeasuredLine } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import { CloseIcon, SeverityIcon } from '../ui/icons.tsx';
import { PoiMarker, PoiReadout } from '../ui/poi.tsx';
import { Anchored, Callout } from './MapAnchors.tsx';
import { isPoiOverview, visiblePois } from './visiblePois.ts';
import { useSurface, type Insets } from './surface.ts';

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

export function MapOverlay({ line, insets, devicePosition }: { line: MeasuredLine; insets: Insets; devicePosition?: LngLat | undefined }) {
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
      {devicePosition && (
        <Anchored lngLat={devicePosition} className="map-device-position">
          <span className="map-device-position-dot" role="img" aria-label="Aktueller Standort" />
        </Anchored>
      )}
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
          <PoiMarker poi={poi} compact={isPoiOverview(metresPerPixel)} selected={poi.id === selection.poiId} onClick={() => dispatch({ type: 'poi', poiId: poi.id })} />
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
