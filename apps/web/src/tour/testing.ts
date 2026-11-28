/** Test helpers: the contract's example, and variants of it that still pass the contract's parser. */
import { exampleTour } from '@wander/contracts/fixtures';
import { TOUR_SCHEMA_VERSION } from '@wander/contracts';
import type { Hazard as ContractHazard, Poi, Tour as ContractTour } from '@wander/contracts';
import type { Tour } from './model.ts';
import { readTour } from './source.ts';

/** A moment while every forecast of the example is still valid. */
export const WHILE_VALID = new Date('2026-10-09T20:00:00Z');
/** Well after the example's forecasts have expired. */
export const AFTER_EXPIRY = new Date('2026-11-28T12:00:00Z');

export function open(document: unknown, now: Date = WHILE_VALID): Tour {
  const loaded = readTour(document, now);
  if (!loaded.ok) throw new Error(`Test tour was rejected: ${loaded.problem.explanation} ${loaded.problem.details.join('; ')}`);
  return loaded.tour;
}

export const example = (now: Date = WHILE_VALID) => open(exampleTour, now);

type ExtraHazard = Pick<ContractHazard, 'id' | 'severity' | 'fromM' | 'toM'> & Partial<ContractHazard>;

/** The example with further hazards on stage 1, for overlap cases the shared fixture does not contain. */
export function exampleWithHazards(extra: readonly ExtraHazard[], now: Date = WHILE_VALID): Tour {
  const copy = structuredClone(exampleTour) as ContractTour;
  for (const hazard of extra) {
    copy.hazards.push({
      category: 'steep_trail',
      title: hazard.id,
      detail: null,
      stageId: 'stage-1',
      window: null,
      evidenceIds: ['ev-terrain'],
      ...hazard,
    });
  }
  return open(copy, now);
}

/** Four hazards on stage 1 that overlap the way the design reference shows. */
export const overlapping = () =>
  exampleWithHazards([
    { id: 'ice', severity: 'hazard', fromM: 0, toM: 1700, category: 'icing' },
    { id: 'snow', severity: 'hazard', fromM: 1300, toM: 2100, category: 'recent_snow' },
    { id: 'steep', severity: 'caution', fromM: 1350, toM: 2100 },
    { id: 'cold', severity: 'caution', fromM: 2100, toM: 3003, category: 'cold' },
  ]);

/** The example as a 1.1 tour with two places on stage 1, listed out of order. */
export function exampleWithPois(now: Date = WHILE_VALID): Tour {
  const copy = structuredClone(exampleTour) as ContractTour;
  const place = (id: string, distanceM: number, kind: Poi['kind'], name: string | null): Poi => ({
    id,
    kind,
    name,
    position: [7.74 + distanceM / 1e6, 46.01],
    elevationM: 1700,
    stageId: 'stage-1',
    distanceM,
    offRouteM: 40,
    evidenceId: 'ev-places',
  });
  copy.schemaVersion = TOUR_SCHEMA_VERSION;
  copy.pois = [place('poi-a', 2400, 'hut', 'Furi'), place('poi-b', 600, 'water', null)];
  return open(copy, now);
}
