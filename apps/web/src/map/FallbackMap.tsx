import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bounds, type Point } from '../tour/geometry.ts';
import type { LngLat } from '../tour/model.ts';
import type { RouteParts } from './routeData.ts';
import { createEmitter, type Insets, type Surface } from './surface.ts';

const MARGIN = 44;
const METRES_PER_DEGREE = 111_320;

interface Projection {
  project(lngLat: LngLat): Point;
  metresPerPixel: number;
}

/** North-up, equal scale in both directions at the route's latitude. */
function fitProjection(coordinates: readonly LngLat[], width: number, height: number, insets: Insets): Projection {
  const [west, south, east, north] = bounds(coordinates);
  const midLat = (south + north) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  // Less breathing room where the free space is small, so the route keeps its size.
  const margin = Math.min(MARGIN, Math.max(22, (height - insets.top - insets.bottom) * 0.14));
  const availableW = Math.max(60, width - insets.left - insets.right - margin * 2);
  const availableH = Math.max(60, height - insets.top - insets.bottom - margin * 2);
  const scale = Math.min(availableW / Math.max((east - west) * kx, 1e-9), availableH / Math.max(north - south, 1e-9));
  const cx = insets.left + margin + availableW / 2;
  const cy = insets.top + margin + availableH / 2;
  return {
    project: ([lng, lat]) => ({ x: cx + (lng - (west + east) / 2) * kx * scale, y: cy - (lat - midLat) * scale }),
    metresPerPixel: METRES_PER_DEGREE / scale,
  };
}

function scaleBar(metresPerPixel: number): { metres: number; pixels: number; label: string } {
  const candidates = [100, 200, 500, 1000, 2000, 5000];
  const metres = candidates.findLast((m) => m / metresPerPixel <= 110) ?? 100;
  return { metres, pixels: metres / metresPerPixel, label: metres >= 1000 ? `${metres / 1000} km` : `${metres} m` };
}

export interface FallbackMapProps {
  route: RouteParts;
  insets: Insets;
  devicePosition?: LngLat | undefined;
  register(surface: Surface): () => void;
  onTap(point: Point): void;
}

/**
 * The map without WebGL: land, the route with its hazard intervals and a
 * scale. No tiles and no network, so it also carries the workspace while the
 * WebGL map is still loading.
 */
export function FallbackMap({ route, insets, register, onTap, devicePosition }: FallbackMapProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => setSize({ width: svg.clientWidth, height: svg.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const projection = useMemo(
    () => fitProjection(devicePosition ? [...route.line.coordinates, devicePosition] : route.line.coordinates, size.width, size.height, insets),
    [route.line, devicePosition, size.width, size.height, insets.top, insets.right, insets.bottom, insets.left],
  );

  const emitter = useMemo(createEmitter, []);
  const projectionRef = useRef(projection);
  useLayoutEffect(() => {
    projectionRef.current = projection;
    emitter.emit();
  }, [projection, emitter]);

  useEffect(
    () => register({ project: (lngLat) => projectionRef.current.project(lngLat), subscribe: emitter.subscribe }),
    [register, emitter],
  );

  const path = (coordinates: readonly LngLat[]) =>
    coordinates
      .map((c, i) => {
        const p = projection.project(c);
        return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      })
      .join('');

  const bar = scaleBar(projection.metresPerPixel);
  const barX = size.width - insets.right - 16 - bar.pixels;
  const barY = size.height - insets.bottom - 18;

  return (
    <svg
      ref={svgRef}
      className="map-fallback"
      role="img"
      aria-label="Simplified map of the stage without terrain background"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        onTap({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      }}
    >
      {size.width > 0 && (
        <>
          {route.others.map((coordinates, i) => (
            <path key={i} className="fallback-other" d={path(coordinates)} />
          ))}
          {route.selected && (
            <path className="fallback-selected" data-severity={route.selected.hazard.severity} d={path(route.selected.coordinates)} />
          )}
          <path className="fallback-casing" d={path(route.line.coordinates)} />
          <path className="fallback-route" d={path(route.line.coordinates)} />
          {route.intervals.map((interval, i) => (
            <path key={i} className="fallback-interval" data-severity={interval.severity} d={path(interval.coordinates)} />
          ))}
          <g className="fallback-scale" transform={`translate(${barX.toFixed(1)} ${barY.toFixed(1)})`}>
            <path d={`M0 -5V0H${bar.pixels.toFixed(1)}V-5`} />
            <text x={bar.pixels / 2} y={-8} textAnchor="middle">
              {bar.label}
            </text>
          </g>
        </>
      )}
    </svg>
  );
}
