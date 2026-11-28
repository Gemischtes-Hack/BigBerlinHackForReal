import { useEffect, useState } from 'react';
import { haversineM, type HazardCategory, type HazardSeverity, type Poi } from '@wander/contracts';
import { PLANNING_API, type PlanResult } from './client.ts';

/** What `POST /planning/annotate` answers for one planner line. Distances are metres along the line. */
export interface LineAnnotation {
  lengthM: number;
  hazards: { fromM: number; toM: number; category: HazardCategory; severity: HazardSeverity; title: string }[];
  pois: Poi[];
  /** German notes for sources that were not reached. */
  unchecked: string[];
}

export type AnnotationState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; annotation: LineAnnotation }
  | { status: 'unavailable'; reason: string };

type Coord = [number, number, number] | [number, number];

/** Answers per line, kept for the page view so switching variants back and forth asks once. */
const cache = new Map<string, Promise<LineAnnotation>>();
const keyOf = (coordinates: readonly Coord[]) =>
  `${coordinates.length}:${coordinates[0]?.join(',')}:${coordinates[Math.floor(coordinates.length / 2)]?.join(',')}:${coordinates.at(-1)?.join(',')}`;

export function requestAnnotation(coordinates: readonly Coord[], signal?: AbortSignal): Promise<LineAnnotation> {
  const key = keyOf(coordinates);
  const hit = cache.get(key);
  if (hit) return hit;
  const request = fetch(`${PLANNING_API}/planning/annotate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: coordinates.map(([lon, lat]) => [lon, lat]) }),
    signal,
  }).then(async (response) => {
    if (!response.ok) throw new Error(`API ${response.status}`);
    return (await response.json()) as LineAnnotation;
  });
  cache.set(key, request);
  request.catch(() => cache.delete(key));
  return request;
}

const DEBOUNCE_MS = 400;

/** Hazards and places of the selected variant, asked for after a short pause. */
export function usePlanAnnotations(plan: PlanResult | undefined, selected: string): AnnotationState {
  const [state, setState] = useState<AnnotationState>({ status: 'idle' });
  const alternative = plan?.alternatives.find((alt) => alt.id === selected);
  const coordinates = alternative?.coordinates as Coord[] | undefined;
  useEffect(() => {
    if (!coordinates || coordinates.length < 2) {
      setState({ status: 'idle' });
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    const timer = window.setTimeout(() => {
      requestAnnotation(coordinates)
        .then((annotation) => live && setState({ status: 'ready', annotation }))
        .catch((error: unknown) => live && setState({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) }));
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [coordinates]);
  return state;
}

/** The part of a line between two distances along it, for drawing a hazard stretch. */
export function sliceLine(coordinates: readonly Coord[], fromM: number, toM: number): [number, number][] {
  const out: [number, number][] = [];
  let travelled = 0;
  for (let i = 1; i < coordinates.length; i += 1) {
    const a = coordinates[i - 1]!;
    const b = coordinates[i]!;
    const length = haversineM([a[0], a[1]], [b[0], b[1]]);
    const start = travelled;
    const end = travelled + length;
    travelled = end;
    if (end < fromM || start > toM || length === 0) continue;
    const at = (m: number): [number, number] => {
      const t = Math.min(1, Math.max(0, (m - start) / length));
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (out.length === 0) out.push(at(Math.max(fromM, start)));
    out.push(at(Math.min(toM, end)));
  }
  return out;
}

/** GeoJSON for the planner map's hazard and place layers. */
export function annotationData(coordinates: readonly Coord[] | undefined, state: AnnotationState) {
  const empty = { type: 'FeatureCollection' as const, features: [] as never[] };
  if (!coordinates || state.status !== 'ready') return { hazards: empty, pois: empty };
  const { annotation } = state;
  // The server measured the same line; scale in case rounding left a few metres between the two.
  const own = sliceLength(coordinates);
  const k = annotation.lengthM > 0 ? own / annotation.lengthM : 1;
  return {
    hazards: {
      type: 'FeatureCollection' as const,
      features: annotation.hazards
        .map((hazard) => ({
          type: 'Feature' as const,
          properties: { severity: hazard.severity, title: hazard.title },
          geometry: { type: 'LineString' as const, coordinates: sliceLine(coordinates, hazard.fromM * k, hazard.toM * k) },
        }))
        .filter((feature) => feature.geometry.coordinates.length >= 2),
    },
    pois: {
      type: 'FeatureCollection' as const,
      features: annotation.pois.map((poi) => ({
        type: 'Feature' as const,
        properties: { kind: poi.kind, name: poi.name ?? '' },
        geometry: { type: 'Point' as const, coordinates: poi.position },
      })),
    },
  };
}

function sliceLength(coordinates: readonly Coord[]): number {
  let total = 0;
  for (let i = 1; i < coordinates.length; i += 1) total += haversineM([coordinates[i - 1]![0], coordinates[i - 1]![1]], [coordinates[i]![0], coordinates[i]![1]]);
  return total;
}
