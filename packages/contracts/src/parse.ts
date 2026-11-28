import type * as z from 'zod';
import { EVIDENCE_STATUS_LABEL_DE } from './evidence.ts';
import type { Evidence, EvidenceStatus } from './evidence.ts';
import { PackManifestSchema } from './manifest.ts';
import type { PackManifest } from './manifest.ts';
import type { StageInterval } from './primitives.ts';
import { TourSchema } from './tour.ts';
import type { Tour } from './tour.ts';
import {
  PACK_MANIFEST_SCHEMA,
  PACK_MANIFEST_SCHEMA_VERSION,
  TOUR_SCHEMA,
  TOUR_SCHEMA_VERSION,
  checkVersion,
} from './version.ts';
import type { Incompatibility, VersionNotice } from './version.ts';

export interface ValidationIssue {
  /** Dotted path into the document, e.g. "hazards.0.stageId". */
  path: string;
  message: string;
}

/** One source that is missing, stale or does not reach the whole tour. */
export interface EvidenceGap {
  evidenceId: string;
  kind: Evidence['kind'];
  provider: Evidence['provider'];
  model: Evidence['model'];
  status: EvidenceStatus;
  extent: Evidence['coverage']['extent'];
  /** German label: "nicht geprüft", "veraltet" or "teilweise geprüft". */
  label: string;
  /** German explanation from the source record, when it has one. */
  detail: string | null;
  /** Stretches of the tour this source does not answer for. */
  uncovered: StageInterval[];
}

export type TourParseResult =
  /** Every source was obtained and reaches the whole tour. */
  | { outcome: 'complete'; tour: Tour; gaps: []; notices: VersionNotice[] }
  /** The tour is usable, and `gaps` lists what could not be checked. */
  | { outcome: 'partial'; tour: Tour; gaps: EvidenceGap[]; notices: VersionNotice[] }
  /** Another schema or major version. Nothing was read. */
  | { outcome: 'incompatible'; incompatibility: Incompatibility }
  /** A supported version that breaks the contract. */
  | { outcome: 'invalid'; issues: ValidationIssue[] };

export type PackManifestParseResult =
  | { outcome: 'valid'; manifest: PackManifest; notices: VersionNotice[] }
  | { outcome: 'incompatible'; incompatibility: Incompatibility }
  | { outcome: 'invalid'; issues: ValidationIssue[] };

function toIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));
}

function uncoveredIntervals(tour: Tour, evidence: Evidence): StageInterval[] {
  const gaps: StageInterval[] = [];
  for (const stage of tour.stages) {
    const covered = evidence.coverage.intervals
      .filter((interval) => interval.stageId === stage.id)
      .sort((a, b) => a.fromM - b.fromM);
    let cursor = 0;
    for (const interval of covered) {
      if (interval.fromM > cursor) gaps.push({ stageId: stage.id, fromM: cursor, toM: interval.fromM });
      cursor = Math.max(cursor, interval.toM);
    }
    if (cursor < stage.distanceM) gaps.push({ stageId: stage.id, fromM: cursor, toM: stage.distanceM });
  }
  return gaps;
}

/** A source that answered for only part of the tour is not reported as plainly checked. */
function gapLabel(evidence: Evidence): string {
  if (evidence.status !== 'ok') return EVIDENCE_STATUS_LABEL_DE[evidence.status];
  return evidence.coverage.extent === 'partial' ? 'teilweise geprüft' : EVIDENCE_STATUS_LABEL_DE.not_checked;
}

/** Lists every source that is not both ok and covering the whole tour. */
export function listEvidenceGaps(tour: Tour): EvidenceGap[] {
  return tour.evidence
    .filter((evidence) => evidence.status !== 'ok' || evidence.coverage.extent !== 'full')
    .map((evidence) => ({
      evidenceId: evidence.id,
      kind: evidence.kind,
      provider: evidence.provider,
      model: evidence.model,
      status: evidence.status,
      extent: evidence.coverage.extent,
      label: gapLabel(evidence),
      detail: evidence.detail,
      uncovered: uncoveredIntervals(tour, evidence),
    }));
}

/**
 * Reads an untrusted tour document. Never throws: the outcome tells a client
 * whether to show the tour, show it with gaps, or explain why it cannot.
 */
export function parseTour(input: unknown): TourParseResult {
  const version = checkVersion(input, { schema: TOUR_SCHEMA, schemaVersion: TOUR_SCHEMA_VERSION }, 'Diese Tour');
  if (!version.compatible) return { outcome: 'incompatible', incompatibility: version.incompatibility };

  const parsed = TourSchema.safeParse(input);
  if (!parsed.success) return { outcome: 'invalid', issues: toIssues(parsed.error) };

  const gaps = listEvidenceGaps(parsed.data);
  if (gaps.length === 0) return { outcome: 'complete', tour: parsed.data, gaps: [], notices: version.notices };
  return { outcome: 'partial', tour: parsed.data, gaps, notices: version.notices };
}

/** Reads an untrusted pack manifest. Byte and hash verification of assets belongs to the offline lane. */
export function parsePackManifest(input: unknown): PackManifestParseResult {
  const version = checkVersion(
    input,
    { schema: PACK_MANIFEST_SCHEMA, schemaVersion: PACK_MANIFEST_SCHEMA_VERSION },
    'Dieses Offline-Paket',
  );
  if (!version.compatible) return { outcome: 'incompatible', incompatibility: version.incompatibility };

  const parsed = PackManifestSchema.safeParse(input);
  if (!parsed.success) return { outcome: 'invalid', issues: toIssues(parsed.error) };
  return { outcome: 'valid', manifest: parsed.data, notices: version.notices };
}
