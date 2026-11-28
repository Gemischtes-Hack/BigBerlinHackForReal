/**
 * Pack manifest: the list of assets a tour needs to open without a server.
 *
 * PROVISIONAL. tour-contract (lane B, issue #1) owns the versioned manifest
 * ("required assets, sizes, hashes and source permissions"). Until its Zod
 * schema merges, this module is the single place that knows the manifest
 * shape. Replace `parsePackManifest` with the contract schema on integration;
 * the storage code only relies on the exported types.
 */

export const PACK_SCHEMA = 'wander.pack/provisional-1';

/** What a consumer does with an asset. The storage layer treats all roles alike. */
export type AssetRole = 'tour' | 'map-descriptor' | 'map' | 'terrain' | 'other';

/**
 * Offline rights of a source. There is deliberately no "unknown" value:
 * a pack cannot be built or installed until the rights of every source are stated.
 */
export type OfflineUse = 'redistributable' | 'cache-permitted';

export interface SourcePermission {
  provider: string;
  license: string;
  /** Text shown next to the data, online and offline. */
  attribution: string;
  offlineUse: OfflineUse;
  termsUrl?: string;
}

export interface PackAsset {
  /** Relative path inside the pack, e.g. `tiles/map/13/4271/2913.png`. */
  path: string;
  /** Lower-case hex SHA-256 of the asset bytes. */
  sha256: string;
  /** Exact size in bytes. */
  bytes: number;
  mediaType: string;
  role: AssetRole;
  /** Key into `PackManifest.sources`. */
  source: string;
}

export interface PackManifest {
  schema: typeof PACK_SCHEMA;
  tourId: string;
  /** Opaque version label. Two manifests with the same version carry the same assets. */
  version: string;
  title: string;
  /** UTC instant at which the pack was snapshotted. */
  createdAt: string;
  sources: Record<string, SourcePermission>;
  assets: PackAsset[];
}

export class ManifestError extends Error {
  readonly issues: string[];
  /** True when the document declares a schema this build does not read. */
  readonly incompatible: boolean;

  constructor(issues: string[], incompatible = false) {
    super(`Invalid pack manifest: ${issues.join('; ')}`);
    this.name = 'ManifestError';
    this.issues = issues;
    this.incompatible = incompatible;
  }
}

const TOUR_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const PATH_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const MEDIA_TYPE = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/;
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ROLES: readonly AssetRole[] = ['tour', 'map-descriptor', 'map', 'terrain', 'other'];
const OFFLINE_USES: readonly OfflineUse[] = ['redistributable', 'cache-permitted'];

export function isValidTourId(value: unknown): value is string {
  return typeof value === 'string' && TOUR_ID.test(value);
}

export function isValidAssetPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 240) return false;
  return value.split('/').every((segment) => PATH_SEGMENT.test(segment));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Validates an untrusted document and returns a manifest containing only known fields. */
export function parsePackManifest(input: unknown): PackManifest {
  if (!isRecord(input)) throw new ManifestError(['manifest is not an object']);
  if (input.schema !== PACK_SCHEMA) {
    throw new ManifestError(
      [`unsupported schema ${JSON.stringify(input.schema)}, this build reads ${PACK_SCHEMA}`],
      true,
    );
  }

  const issues: string[] = [];
  if (!isValidTourId(input.tourId)) issues.push('tourId must be a lower-case slug');
  if (typeof input.version !== 'string' || !VERSION.test(input.version)) issues.push('version is malformed');
  if (!nonEmptyString(input.title)) issues.push('title is missing');
  if (typeof input.createdAt !== 'string' || !UTC_INSTANT.test(input.createdAt) || Number.isNaN(Date.parse(input.createdAt))) {
    issues.push('createdAt must be a UTC instant');
  }

  const sources: Record<string, SourcePermission> = {};
  if (!isRecord(input.sources)) {
    issues.push('sources is missing');
  } else {
    for (const [key, raw] of Object.entries(input.sources)) {
      if (!isRecord(raw)) {
        issues.push(`source ${key} is not an object`);
        continue;
      }
      const offlineUse = raw.offlineUse as OfflineUse;
      if (!nonEmptyString(raw.provider)) issues.push(`source ${key}: provider is missing`);
      if (!nonEmptyString(raw.license)) issues.push(`source ${key}: license is missing`);
      if (!nonEmptyString(raw.attribution)) issues.push(`source ${key}: attribution is missing`);
      if (!OFFLINE_USES.includes(offlineUse)) {
        issues.push(`source ${key}: offline rights are not stated as ${OFFLINE_USES.join(' or ')}`);
      }
      if (raw.termsUrl !== undefined && !nonEmptyString(raw.termsUrl)) issues.push(`source ${key}: termsUrl is empty`);
      sources[key] = {
        provider: String(raw.provider),
        license: String(raw.license),
        attribution: String(raw.attribution),
        offlineUse,
        ...(typeof raw.termsUrl === 'string' ? { termsUrl: raw.termsUrl } : {}),
      };
    }
  }

  const assets: PackAsset[] = [];
  if (!Array.isArray(input.assets) || input.assets.length === 0) {
    issues.push('assets is empty');
  } else {
    const seen = new Set<string>();
    input.assets.forEach((raw: unknown, index: number) => {
      if (!isRecord(raw)) {
        issues.push(`asset #${index} is not an object`);
        return;
      }
      const label = typeof raw.path === 'string' ? raw.path : `#${index}`;
      if (!isValidAssetPath(raw.path)) issues.push(`asset ${label}: path is not a safe relative path`);
      else if (seen.has(raw.path)) issues.push(`asset ${label}: duplicate path`);
      else seen.add(raw.path);
      if (typeof raw.sha256 !== 'string' || !SHA256.test(raw.sha256)) issues.push(`asset ${label}: sha256 is malformed`);
      if (typeof raw.bytes !== 'number' || !Number.isSafeInteger(raw.bytes) || raw.bytes < 0) {
        issues.push(`asset ${label}: bytes must be a non-negative integer`);
      }
      if (typeof raw.mediaType !== 'string' || !MEDIA_TYPE.test(raw.mediaType)) issues.push(`asset ${label}: mediaType is malformed`);
      if (!ROLES.includes(raw.role as AssetRole)) issues.push(`asset ${label}: unknown role`);
      if (typeof raw.source !== 'string' || !Object.hasOwn(sources, raw.source)) {
        issues.push(`asset ${label}: source is not declared in sources`);
      }
      assets.push({
        path: String(raw.path),
        sha256: String(raw.sha256),
        bytes: Number(raw.bytes),
        mediaType: String(raw.mediaType),
        role: raw.role as AssetRole,
        source: String(raw.source),
      });
    });
    if (assets.filter((asset) => asset.role === 'tour').length !== 1) {
      issues.push('a pack carries exactly one asset with role "tour"');
    }
  }

  if (issues.length > 0) throw new ManifestError(issues);
  return {
    schema: PACK_SCHEMA,
    tourId: input.tourId as string,
    version: input.version as string,
    title: (input.title as string).trim(),
    createdAt: input.createdAt as string,
    sources,
    assets,
  };
}

export function packBytes(manifest: PackManifest): number {
  return manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0);
}

export function findAsset(manifest: PackManifest, path: string): PackAsset | undefined {
  return manifest.assets.find((asset) => asset.path === path);
}

/** Sources actually referenced by assets, for attribution next to the data. */
export function attributions(manifest: PackManifest): SourcePermission[] {
  const used = new Set(manifest.assets.map((asset) => asset.source));
  return Object.entries(manifest.sources)
    .filter(([key]) => used.has(key))
    .map(([, source]) => source);
}
