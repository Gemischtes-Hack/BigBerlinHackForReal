import * as z from 'zod';
import { IdSchema, InstantSchema, StageIntervalSchema } from './primitives.ts';
import type { Instant } from './primitives.ts';

export const EvidenceKindSchema = z.enum(['route', 'terrain', 'weather', 'daylight', 'avalanche_bulletin', 'place']);
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;

/** Keeps deterministic runs, ensembles and observations apart so they are never merged silently. */
export const EvidenceProductSchema = z.enum([
  'deterministic',
  'ensemble',
  'observation',
  'bulletin',
  'computed',
  'map_data',
]);
export type EvidenceProduct = z.infer<typeof EvidenceProductSchema>;

/**
 * - ok: retrieved and valid when checked
 * - stale: retrieved, but older than the producer accepts for this tour
 * - unavailable: the source could not be reached or returned nothing usable
 * - unsupported_region: the source does not cover this area
 * - not_checked: the producer did not query the source
 */
export const EvidenceStatusSchema = z.enum(['ok', 'stale', 'unavailable', 'unsupported_region', 'not_checked']);
export type EvidenceStatus = z.infer<typeof EvidenceStatusSchema>;

/**
 * Which parts of the tour the source answers for. `intervals` always lists the
 * covered stretches: every whole stage for "full", nothing for "none".
 */
export const CoverageSchema = z.object({
  extent: z.enum(['full', 'partial', 'none']),
  intervals: z.array(StageIntervalSchema),
});
export type Coverage = z.infer<typeof CoverageSchema>;

const evidenceBase = {
  id: IdSchema,
  kind: EvidenceKindSchema,
  provider: z.object({ id: IdSchema, name: z.string().min(1) }),
  /** Null for sources that are not model output, such as map data or a bulletin. */
  model: z.object({ id: IdSchema, name: z.string().min(1) }).nullable(),
  product: EvidenceProductSchema,
  /** True for invented example data. Clients label it instead of presenting it as a real source. */
  synthetic: z.boolean(),
  checkedAt: InstantSchema,
  coverage: CoverageSchema,
};

export const AvailableEvidenceSchema = z.object({
  ...evidenceBase,
  status: z.enum(['ok', 'stale']),
  issuedAt: InstantSchema,
  /** `until` is null for sources without a stated expiry, such as terrain. */
  valid: z.object({ from: InstantSchema, until: InstantSchema.nullable() }),
  /** Optional German note about limits of the source. */
  detail: z.string().min(1).nullable(),
});
export type AvailableEvidence = z.infer<typeof AvailableEvidenceSchema>;

export const MissingEvidenceSchema = z.object({
  ...evidenceBase,
  status: z.enum(['unavailable', 'unsupported_region', 'not_checked']),
  issuedAt: z.null(),
  valid: z.null(),
  /** German reason why nothing was obtained. Required so a gap is never unexplained. */
  detail: z.string().min(1),
});
export type MissingEvidence = z.infer<typeof MissingEvidenceSchema>;

export const EvidenceSchema = z.discriminatedUnion('status', [AvailableEvidenceSchema, MissingEvidenceSchema]);
export type Evidence = z.infer<typeof EvidenceSchema>;

export function isEvidenceAvailable(evidence: Evidence): evidence is AvailableEvidence {
  return evidence.status === 'ok' || evidence.status === 'stale';
}

/** Field wording from the project brief: missing coverage reads "nicht geprüft". */
export const EVIDENCE_STATUS_LABEL_DE: Record<EvidenceStatus, string> = {
  ok: 'geprüft',
  stale: 'veraltet',
  unavailable: 'nicht geprüft',
  unsupported_region: 'nicht geprüft',
  not_checked: 'nicht geprüft',
};

/** The same wording in English, the app's display language: missing coverage reads "not checked". */
export const EVIDENCE_STATUS_LABEL_EN: Record<EvidenceStatus, string> = {
  ok: 'checked',
  stale: 'out of date',
  unavailable: 'not checked',
  unsupported_region: 'not checked',
  not_checked: 'not checked',
};

/**
 * Status as it should be shown at `at`. Evidence saved as ok becomes stale once
 * its valid interval has ended, which matters when a tour is reopened offline.
 */
export function evidenceStatusAt(evidence: Evidence, at: Instant): EvidenceStatus {
  if (evidence.status !== 'ok') return evidence.status;
  const until = evidence.valid.until;
  return until !== null && Date.parse(at) > Date.parse(until) ? 'stale' : 'ok';
}
