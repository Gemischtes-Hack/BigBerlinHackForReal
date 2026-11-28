import { createHash } from 'node:crypto';
import { toGeoJson } from '../src/along.ts';
import { buildExampleTour, buildIncompatibleTour } from '../src/fixtures/index.ts';
import type { PackAsset, PackManifest, SourcePermission } from '../src/manifest.ts';
import { PACK_MANIFEST_SCHEMA, PACK_MANIFEST_SCHEMA_VERSION } from '../src/version.ts';

const EXAMPLE_DIR = 'zermatt-schwarzsee';

const serialize = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const FIXTURE_PERMISSION: SourcePermission = {
  providerId: 'wander-fixture',
  providerName: 'Wander Beispieldaten',
  attribution: 'Synthetische Beispieldaten des Wander-Teams',
  license: 'Eigene synthetische Daten ohne Rechte Dritter',
  offlineUse: 'permitted',
  termsUrl: null,
};

function asset(path: string, kind: PackAsset['kind'], mediaType: string, content: string): PackAsset {
  const bytes = Buffer.from(content, 'utf8');
  return {
    path,
    kind,
    mediaType,
    required: true,
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    permissions: [FIXTURE_PERMISSION],
  };
}

/** Every published fixture file, keyed by its path below `fixtures/`. */
export function renderFixtureFiles(): Map<string, string> {
  const example = buildExampleTour();
  const tourJson = serialize(example);
  const routeGeoJson = serialize(toGeoJson(example));

  const assets = [
    asset('tour.json', 'tour', 'application/json', tourJson),
    asset('route.geojson', 'route_overlay', 'application/geo+json', routeGeoJson),
  ];
  const manifest: PackManifest = {
    schema: PACK_MANIFEST_SCHEMA,
    schemaVersion: PACK_MANIFEST_SCHEMA_VERSION,
    packId: 'pack-example-zermatt-schwarzsee',
    tourId: example.id,
    packVersion: 1,
    createdAt: example.generatedAt,
    totalBytes: assets.reduce((total, entry) => total + entry.bytes, 0),
    assets,
  };

  return new Map([
    [`${EXAMPLE_DIR}/tour.json`, tourJson],
    [`${EXAMPLE_DIR}/route.geojson`, routeGeoJson],
    [`${EXAMPLE_DIR}/manifest.json`, serialize(manifest)],
    ['variants/tour.complete.json', serialize(buildExampleTour({ complete: true }))],
    ['variants/tour.incompatible-version.json', serialize(buildIncompatibleTour())],
  ]);
}
