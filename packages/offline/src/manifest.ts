/**
 * Pack manifest as defined by @wander/contracts, plus the rules the offline
 * lane adds before anything is stored: the manifest must be readable by this
 * build and every source must permit keeping its data on the device.
 */
import { parsePackManifest } from '@wander/contracts';
import type { PackAsset, PackManifest, SourcePermission } from '@wander/contracts';

export type { PackAsset, PackManifest, SourcePermission };

export class ManifestError extends Error {
  readonly issues: string[];
  /** True when the document uses another schema or major version. */
  readonly incompatible: boolean;
  /** German text from the contract that can be shown to the hiker. */
  readonly explanation: string | undefined;

  constructor(issues: string[], options: { incompatible?: boolean; explanation?: string } = {}) {
    super(`Invalid pack manifest: ${issues.join('; ')}`);
    this.name = 'ManifestError';
    this.issues = issues;
    this.incompatible = options.incompatible ?? false;
    this.explanation = options.explanation;
  }
}

/** A source in the manifest does not state that offline use is permitted. */
export class OfflineRightsError extends Error {
  readonly paths: string[];

  constructor(paths: string[]) {
    super(`Offline use is not permitted or not confirmed for ${paths.length} assets, first: ${paths[0]}`);
    this.name = 'OfflineRightsError';
    this.paths = paths;
  }
}

/** Reads an untrusted manifest. Throws ManifestError or OfflineRightsError. */
export function readPackManifest(input: unknown): PackManifest {
  const result = parsePackManifest(input);
  if (result.outcome === 'incompatible') {
    const { found, supported, explanation } = result.incompatibility;
    throw new ManifestError(
      [`found ${found.schema ?? 'no schema'} ${found.schemaVersion ?? ''}, this build reads ${supported.schema} ${supported.schemaVersion}`],
      { incompatible: true, explanation },
    );
  }
  if (result.outcome === 'invalid') {
    throw new ManifestError(result.issues.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message)));
  }
  const withoutRights = result.manifest.assets
    .filter((asset) => asset.permissions.some((permission) => permission.offlineUse !== 'permitted'))
    .map((asset) => asset.path);
  if (withoutRights.length > 0) throw new OfflineRightsError(withoutRights);
  return result.manifest;
}

export function findAsset(manifest: PackManifest, path: string): PackAsset | undefined {
  return manifest.assets.find((asset) => asset.path === path);
}

/** Distinct sources of a pack, for attribution next to the data. */
export function attributions(manifest: PackManifest): SourcePermission[] {
  const seen = new Map<string, SourcePermission>();
  for (const asset of manifest.assets) {
    for (const permission of asset.permissions) seen.set(`${permission.providerId}\n${permission.attribution}`, permission);
  }
  return [...seen.values()];
}

/** True when `offered` is the same pack at a version the device already has, or an older one. */
export function isSameOrOlder(offered: PackManifest, active: PackManifest): boolean {
  return offered.packId === active.packId && offered.packVersion <= active.packVersion;
}
