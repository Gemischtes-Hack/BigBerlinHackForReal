/** Pack creation: turns a tour snapshot and its files into a contract manifest with sizes, hashes and rights. */
import { PACK_MANIFEST_SCHEMA, PACK_MANIFEST_SCHEMA_VERSION } from '@wander/contracts';

import { sha256Hex } from './hash.ts';
import { readPackManifest } from './manifest.ts';
import type { PackAsset, PackManifest, SourcePermission } from './manifest.ts';

export interface PackFile {
  path: string;
  data: Uint8Array;
  kind: PackAsset['kind'];
  mediaType: string;
  /** A pack cannot become active without its required files. Defaults to true. */
  required?: boolean;
  permissions: SourcePermission[];
}

export interface PackInput {
  packId: string;
  tourId: string;
  /** Raise with every refresh of the same pack. */
  packVersion: number;
  /** UTC instant of the snapshot. */
  createdAt: string;
  files: PackFile[];
}

export interface BuiltPack {
  manifest: PackManifest;
  /** Bytes by asset path, exactly as they must be stored. */
  files: Map<string, Uint8Array>;
}

/**
 * Builds a pack. Throws when the result would not be installable: a malformed
 * manifest, or a source whose terms do not permit offline use.
 */
export async function createPack(input: PackInput): Promise<BuiltPack> {
  const files = new Map<string, Uint8Array>();
  const assets: PackAsset[] = [];
  for (const file of [...input.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    assets.push({
      path: file.path,
      kind: file.kind,
      mediaType: file.mediaType,
      required: file.required ?? true,
      bytes: file.data.byteLength,
      sha256: await sha256Hex(file.data),
      permissions: file.permissions,
    });
    files.set(file.path, file.data);
  }
  const manifest = readPackManifest({
    schema: PACK_MANIFEST_SCHEMA,
    schemaVersion: PACK_MANIFEST_SCHEMA_VERSION,
    packId: input.packId,
    tourId: input.tourId,
    packVersion: input.packVersion,
    createdAt: input.createdAt,
    totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
    assets,
  });
  return { manifest, files };
}
