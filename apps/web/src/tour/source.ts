import { evidenceStatusAt, hazardPassage, parseTour, toInstant, type Tour as ContractTour } from '@wander/contracts';
import { completeExampleTour, exampleTour, incompatibleExampleTour } from '@wander/contracts/fixtures';
import type { Tour } from './model.ts';

/**
 * Why a document could not be opened, in words for the hiker. Incompatible
 * versions carry the contract's own German explanation.
 */
export interface TourProblem {
  kind: 'incompatible' | 'invalid';
  explanation: string;
  /** Technical lines for whoever produced the document. */
  details: string[];
}

export type LoadedTour = { ok: true; tour: Tour } | { ok: false; problem: TourProblem };

/** Groups the contract tour per stage and fixes everything that depends on `now`. */
export function toTourView(tour: ContractTour, outcome: Tour['outcome'], now: Date): Tour {
  const instant = toInstant(now.getTime());
  const { stages, hazards, unassessed, evidence, pois = [], ...rest } = tour;
  return {
    ...rest,
    outcome,
    notices: [],
    stages: stages.map((stage) => ({
      ...stage,
      hazards: hazards
        .filter((hazard) => hazard.stageId === stage.id)
        .sort((a, b) => a.fromM - b.fromM || a.toM - b.toM)
        .map((hazard) => ({ ...hazard, passage: hazardPassage(tour, hazard) })),
      unassessed: unassessed.filter((entry) => entry.stageId === stage.id).sort((a, b) => a.fromM - b.fromM),
      pois: pois.filter((poi) => poi.stageId === stage.id).sort((a, b) => a.distanceM - b.distanceM),
    })),
    evidence: Object.fromEntries(evidence.map((entry) => [entry.id, { ...entry, statusNow: evidenceStatusAt(entry, instant) }])),
  };
}

/** Reads any document through the contract's parser. Never throws. */
export function readTour(document: unknown, now: Date = new Date()): LoadedTour {
  const result = parseTour(document);
  switch (result.outcome) {
    case 'complete':
    case 'partial':
      return {
        ok: true,
        tour: { ...toTourView(result.tour, result.outcome, now), notices: result.notices.map((notice) => notice.explanation) },
      };
    case 'incompatible': {
      const { incompatibility } = result;
      return {
        ok: false,
        problem: {
          kind: 'incompatible',
          explanation: incompatibility.explanation,
          details: [
            `Gefunden: ${incompatibility.found.schema ?? 'unbekanntes Schema'} ${incompatibility.found.schemaVersion ?? 'ohne Version'}`,
            `Unterstützt: ${incompatibility.supported.schema} ${incompatibility.supported.schemaVersion}`,
          ],
        },
      };
    }
    case 'invalid':
      return {
        ok: false,
        problem: {
          kind: 'invalid',
          explanation: 'Die Tour enthält Angaben, die dem vereinbarten Format widersprechen, und wird deshalb nicht angezeigt.',
          details: result.issues.slice(0, 8).map((issue) => `${issue.path}: ${issue.message}`),
        },
      };
  }
}

const EXAMPLES = {
  /** The shared example: weather missing on the last stage, one source unreachable. */
  shared: exampleTour,
  /** Every source answering. */
  complete: completeExampleTour,
  /** A future major version, to show how an unreadable tour is explained. */
  incompatible: incompatibleExampleTour,
} as const;

export type ExampleName = keyof typeof EXAMPLES;

export const isExampleName = (name: string | null): name is ExampleName => name !== null && name in EXAMPLES;

/**
 * The versioned example from `@wander/contracts`, opened without keys or a
 * server. This module is the only place in the web client that reads a tour
 * document; everything else works with the view in `model.ts`.
 */
export function loadExampleTour(name: ExampleName = 'shared', now: Date = new Date()): LoadedTour {
  return readTour(EXAMPLES[name], now);
}
