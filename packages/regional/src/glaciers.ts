import type { Position } from '@wander/contracts';
import { inPolygons, runs } from './line.ts';
import type { LineInterval, RouteLine } from './line.ts';

export interface Glacier {
  /** OSM id such as "way/123". */
  osmId: string;
  name: string | null;
  polygons: Position[][][];
}

export interface GlacierInterval extends LineInterval {
  osmId: string;
  name: string | null;
  lengthM: number;
  sourceUrl: string;
  text: string;
}

/** Stretches of the route that lie on a mapped glacier. */
export function glacierIntervals(line: RouteLine, glaciers: readonly Glacier[]): GlacierInterval[] {
  return runs(
    line,
    (position) => glaciers.find((glacier) => inPolygons(position, glacier.polygons)) ?? null,
    (a, b) => a === b,
  )
    .filter((run) => run.key !== null)
    .map(({ key, ...interval }) => {
      const glacier = key as Glacier;
      const lengthM = Math.round(interval.toM - interval.fromM);
      return {
        ...interval,
        osmId: glacier.osmId,
        name: glacier.name,
        lengthM,
        sourceUrl: `https://www.openstreetmap.org/${glacier.osmId}`,
        text: `Gletscher${glacier.name === null ? '' : ` ${glacier.name}`} auf etwa ${lengthM} m (OpenStreetMap, Kartenstand ungeprüft).`,
      };
    });
}
