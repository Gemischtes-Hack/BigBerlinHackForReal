/** Pack creation: turns a tour snapshot and its files into a manifest with sizes, hashes and rights. */
import { sha256Hex } from './hash.ts';
import { PACK_SCHEMA, parsePackManifest } from './manifest.ts';
import type { AssetRole, PackAsset, PackManifest, SourcePermission } from './manifest.ts';

export interface PackFile {
  path: string;
  data: Uint8Array;
  mediaType: string;
  role: AssetRole;
  /** Key into `PackInput.sources`. */
  source: string;
}

export interface PackInput {
  tourId: string;
  title: string;
  /** UTC instant of the snapshot. */
  createdAt: string;
  sources: Record<string, SourcePermission>;
  files: PackFile[];
  /** Defaults to a label derived from the content, so identical content yields the same version. */
  version?: string;
}

export interface BuiltPack {
  manifest: PackManifest;
  /** Bytes by asset path. */
  files: Map<string, Uint8Array>;
}

export async function createPack(input: PackInput): Promise<BuiltPack> {
  const files = new Map<string, Uint8Array>();
  const assets: PackAsset[] = [];
  for (const file of [...input.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    assets.push({
      path: file.path,
      sha256: await sha256Hex(file.data),
      bytes: file.data.byteLength,
      mediaType: file.mediaType,
      role: file.role,
      source: file.source,
    });
    files.set(file.path, file.data);
  }

  const sources = Object.fromEntries(Object.entries(input.sources).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const fingerprint = JSON.stringify([input.tourId, input.title, sources, assets.map((asset) => [asset.path, asset.sha256, asset.role, asset.source])]);
  const version = input.version ?? `c-${(await sha256Hex(new TextEncoder().encode(fingerprint))).slice(0, 16)}`;

  // Validate our own output: a pack that cannot be installed must not be published.
  const manifest = parsePackManifest({
    schema: PACK_SCHEMA,
    tourId: input.tourId,
    version,
    title: input.title,
    createdAt: input.createdAt,
    sources,
    assets,
  });
  return { manifest, files };
}
