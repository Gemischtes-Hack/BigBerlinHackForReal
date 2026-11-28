import * as z from 'zod';
import { IdSchema, InstantSchema } from './primitives.ts';
import { PACK_MANIFEST_SCHEMA } from './version.ts';

/** Whether the source's terms allow keeping its data on the device for offline use. */
export const OfflineUseSchema = z.enum(['permitted', 'prohibited', 'unknown']);
export type OfflineUse = z.infer<typeof OfflineUseSchema>;

export const SourcePermissionSchema = z.object({
  /** Matches `evidence.provider.id` in the tour where the asset comes from a tour source. */
  providerId: IdSchema,
  providerName: z.string().min(1),
  attribution: z.string().min(1),
  license: z.string().min(1),
  offlineUse: OfflineUseSchema,
  termsUrl: z.url().nullable(),
});
export type SourcePermission = z.infer<typeof SourcePermissionSchema>;

export const PackAssetKindSchema = z.enum(['tour', 'route_overlay', 'basemap', 'terrain', 'bulletin', 'other']);
export type PackAssetKind = z.infer<typeof PackAssetKindSchema>;

export const PackAssetSchema = z.object({
  /** Relative to the manifest, forward slashes, no leading slash and no "..". */
  path: z
    .string()
    .regex(/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/, 'Expected a relative path with forward slashes')
    .refine((path) => !path.split('/').some((segment) => segment === '.' || segment === '..'), {
      message: 'Path segments "." and ".." are not allowed',
    }),
  kind: PackAssetKindSchema,
  mediaType: z.string().min(1),
  /** A pack without a required asset is incomplete and must not become active. */
  required: z.boolean(),
  bytes: z.number().int().min(0),
  /** Lowercase hex SHA-256 of the exact file bytes. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'Expected a lowercase hex SHA-256'),
  permissions: z.array(SourcePermissionSchema).min(1),
});
export type PackAsset = z.infer<typeof PackAssetSchema>;

export const PackManifestSchema = z
  .object({
    schema: z.literal(PACK_MANIFEST_SCHEMA),
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    packId: IdSchema,
    tourId: IdSchema,
    /** Increases with every refresh of the same pack. */
    packVersion: z.number().int().min(1),
    createdAt: InstantSchema,
    totalBytes: z.number().int().min(0),
    assets: z.array(PackAssetSchema).min(1),
  })
  .superRefine((manifest, context) => {
    const report = (path: (string | number)[], message: string): void => {
      context.addIssue({ code: 'custom', path, message });
    };
    const seen = new Set<string>();
    manifest.assets.forEach((asset, index) => {
      if (seen.has(asset.path)) report(['assets', index, 'path'], `Duplicate path "${asset.path}"`);
      seen.add(asset.path);
    });
    const tours = manifest.assets.filter((asset) => asset.kind === 'tour');
    if (tours.length !== 1) report(['assets'], 'A pack lists exactly one asset of kind "tour"');
    else if (tours[0]?.required !== true) report(['assets'], 'The tour asset must be required');
    const sum = manifest.assets.reduce((total, asset) => total + asset.bytes, 0);
    if (sum !== manifest.totalBytes) report(['totalBytes'], `totalBytes is ${manifest.totalBytes}, assets add up to ${sum}`);
  });
export type PackManifest = z.infer<typeof PackManifestSchema>;
