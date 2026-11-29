import type { Position } from '@wander/contracts';
import { nearestOnLine } from './line.ts';
import type { RouteLine } from './line.ts';

export interface HutFeature {
  osmId: string;
  position: Position;
  tags: Record<string, string>;
}

export interface HutCard {
  osmId: string;
  name: string;
  kind: 'alpine_hut' | 'wilderness_hut' | 'other';
  position: Position;
  stageId: string;
  /** Where along the stage the route comes closest. */
  alongM: number;
  /** Straight-line distance from the nearest route point. */
  distanceM: number;
  /** Out and back along the straight line; a lower bound for the walked detour. */
  detourM: number;
  detourBasis: 'straight line, there and back';
  opening: { status: 'unbekannt' } | { status: 'laut Quelle'; value: string; source: string };
  contact: { phone: string | null; email: string | null; website: string | null };
  links: { label: string; url: string }[];
  elevationM: number | null;
}

const KINDS = new Set(['alpine_hut', 'wilderness_hut']);

/** Hut cards sorted by position along the route. Opening is "unbekannt" unless OSM carries opening_hours. */
export function hutCards(line: RouteLine, huts: readonly HutFeature[], maxDistanceM = 2000): HutCard[] {
  return huts
    .map((hut): HutCard => {
      const near = nearestOnLine(line, hut.position);
      const tags = hut.tags;
      const website = tags['website'] ?? tags['contact:website'] ?? null;
      const links = [{ label: 'OpenStreetMap', url: `https://www.openstreetmap.org/${hut.osmId}` }];
      if (website !== null) links.push({ label: 'Website', url: website });
      const elevation = Number(tags['ele']);
      return {
        osmId: hut.osmId,
        name: tags['name'] ?? 'Unnamed hut',
        kind: KINDS.has(tags['tourism'] ?? '') ? (tags['tourism'] as HutCard['kind']) : 'other',
        position: hut.position,
        stageId: near.stageId,
        alongM: Math.round(near.alongM),
        distanceM: Math.round(near.distanceM),
        detourM: Math.round(2 * near.distanceM),
        detourBasis: 'straight line, there and back',
        opening:
          tags['opening_hours'] === undefined
            ? { status: 'unbekannt' }
            : { status: 'laut Quelle', value: tags['opening_hours'], source: 'OpenStreetMap opening_hours' },
        contact: { phone: tags['phone'] ?? tags['contact:phone'] ?? null, email: tags['email'] ?? tags['contact:email'] ?? null, website },
        links,
        elevationM: Number.isFinite(elevation) ? elevation : null,
      };
    })
    .filter((card) => card.distanceM <= maxDistanceM)
    .sort((a, b) => a.stageId.localeCompare(b.stageId) || a.alongM - b.alongM);
}
