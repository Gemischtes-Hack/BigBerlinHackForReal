/**
 * Builds prepared packs from the shared example of @wander/contracts as static files:
 *
 *   <out>/catalog.json
 *   <out>/<tourId>/<packVersion>/manifest.json
 *   <out>/<tourId>/<packVersion>/<asset path>
 *
 * Usage: node scripts/build-packs.ts [--out public/packs] [--tours id=Title,…] [--refresh]
 *
 * Pack version 1 carries the published example byte for byte (weather missing
 * on stage 3, one source unreachable). `--refresh` builds version 2 of the same
 * tours from the contract's variant in which every source answered, with a
 * re-rendered basemap, as a later snapshot would: about 2 MB change, enough to
 * interrupt by hand on a phone. Output is deterministic and not committed.
 *
 * The tour and its overlay come from the contract. Map tiles, terrain tiles and
 * the bulletin are generated here and labelled synthetic: no provider's
 * offline redistribution rights have been confirmed yet (docs/architecture.md).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { parseTour, toGeoJson } from '@wander/contracts';
import type { SourcePermission, Tour } from '@wander/contracts';
import { completeExampleTour, exampleTour } from '@wander/contracts/fixtures';
import { createPack } from '@wander/offline';
import type { PackFile } from '@wander/offline';

import { BULLETIN_SCHEMA, MAP_SCHEMA, PACK_PATHS } from '../src/offline/pack-documents.ts';
import type { MapDescriptor, PackBulletin } from '../src/offline/pack-documents.ts';
import { routeBounds, totalDistanceM } from '../src/offline/tour-distance.ts';
import { TILE_SIZE, renderDemTile, renderMapTile, tilesCovering } from './lib/terrain.ts';
import type { Bounds } from './lib/terrain.ts';

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'public/packs' },
    tours: { type: 'string', default: `${exampleTour.id}=${exampleTour.title}` },
    refresh: { type: 'boolean', default: false },
  },
});

const MAP_ZOOMS = [11, 12, 13, 14, 15];
const DEM_ZOOMS = [10, 11, 12, 13];
const HOUR = 3_600_000;

/** Same source record as the contract's example manifest. */
const FIXTURE: SourcePermission = {
  providerId: 'wander-fixture',
  providerName: 'Wander Beispieldaten',
  attribution: 'Synthetische Beispieldaten des Wander-Teams',
  license: 'Eigene synthetische Daten ohne Rechte Dritter',
  offlineUse: 'permitted',
  termsUrl: null,
};
const SYNTHETIC_TERRAIN: SourcePermission = {
  providerId: 'wander-synthetic-terrain',
  providerName: 'Wander synthetisches Gelände',
  attribution: 'Karte und Gelände aus einer Formel erzeugt, keine Vermessungsdaten',
  license: 'Eigene synthetische Daten ohne Rechte Dritter',
  offlineUse: 'permitted',
  termsUrl: null,
};

/** The contract's own serialization, so pack bytes equal the published fixture files. */
const serialize = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
const instant = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

function mapFiles(bounds: Bounds, revision: 0 | 1): PackFile[] {
  const descriptor: MapDescriptor = {
    schema: MAP_SCHEMA,
    bounds,
    basemap: { tiles: 'tiles/map/{z}/{x}/{y}.png', tileSize: TILE_SIZE, minzoom: MAP_ZOOMS[0]!, maxzoom: MAP_ZOOMS.at(-1)! },
    terrain: { tiles: 'tiles/dem/{z}/{x}/{y}.png', tileSize: TILE_SIZE, minzoom: DEM_ZOOMS[0]!, maxzoom: DEM_ZOOMS.at(-1)!, encoding: 'terrarium' },
    synthetic: true,
    notice: 'Synthetisches Gelände, keine Vermessungsdaten. Höhenlinien stimmen nicht mit dem Höhenprofil der Tour überein.',
  };
  const files: PackFile[] = [
    { path: PACK_PATHS.map, data: serialize(descriptor), kind: 'other', mediaType: 'application/json', permissions: [SYNTHETIC_TERRAIN] },
  ];
  for (const zoom of MAP_ZOOMS) {
    for (const { z, x, y } of tilesCovering(bounds, zoom)) {
      files.push({ path: `tiles/map/${z}/${x}/${y}.png`, data: renderMapTile(z, x, y, revision), kind: 'basemap', mediaType: 'image/png', permissions: [SYNTHETIC_TERRAIN] });
    }
  }
  for (const zoom of DEM_ZOOMS) {
    for (const { z, x, y } of tilesCovering(bounds, zoom)) {
      files.push({ path: `tiles/dem/${z}/${x}/${y}.png`, data: renderDemTile(z, x, y), kind: 'terrain', mediaType: 'image/png', permissions: [SYNTHETIC_TERRAIN] });
    }
  }
  return files;
}

/** An invented bulletin, issued the afternoon before the tour and valid for 24 hours. */
function bulletin(tour: Tour, refreshed: boolean): PackBulletin {
  const issued = Date.parse(tour.generatedAt) - 3 * HOUR - 10 * 60_000 + (refreshed ? 16 * HOUR : 0);
  return {
    schema: BULLETIN_SCHEMA,
    synthetic: true,
    provider: { id: FIXTURE.providerId, name: FIXTURE.providerName },
    region: 'Beispielregion Zermatt',
    status: 'ok',
    checkedAt: instant(Date.parse(tour.generatedAt) - 5 * 60_000 + (refreshed ? 14 * HOUR : 0)),
    issuedAt: instant(issued),
    valid: { from: instant(issued), until: instant(issued + 24 * HOUR) },
    dangerLevel: refreshed ? 1 : 2,
    headline: refreshed ? 'Gering oberhalb von 2400 m' : 'Mäßig oberhalb von 2400 m in Schattenhängen',
    detail: 'Erfundener Beispieltext, kein amtliches Bulletin.',
  };
}

const outDir = resolve(args.out);
const catalog = [];
await rm(outDir, { recursive: true, force: true });

for (const spec of args.tours.split(',')) {
  const [id, title] = spec.split('=') as [string, string | undefined];
  const isSharedExample = id === exampleTour.id && !args.refresh;
  const packVersion = args.refresh ? 2 : 1;

  // Version 2 is the variant with every source answering, kept under the same tour id as a refresh would.
  const base = args.refresh ? completeExampleTour : exampleTour;
  const tour: Tour = {
    ...base,
    id,
    title: title ?? base.title,
    generatedAt: instant(Date.parse(base.generatedAt) + (args.refresh ? 14 * HOUR : 0)),
  };
  const parsed = parseTour(JSON.parse(JSON.stringify(tour)));
  if (parsed.outcome === 'invalid' || parsed.outcome === 'incompatible') throw new Error(`Tour ${id} does not satisfy the contract: ${JSON.stringify(parsed)}`);

  // The shared example is stored as the exact published bytes, not as a re-serialized copy.
  const fixture = (name: string) => readFile(new URL(import.meta.resolve(`@wander/contracts/fixtures/zermatt-schwarzsee/${name}`)));
  const tourBytes = isSharedExample ? new Uint8Array(await fixture('tour.json')) : serialize(tour);
  const routeBytes = isSharedExample ? new Uint8Array(await fixture('route.geojson')) : serialize(toGeoJson(tour));

  const [west, south, east, north] = routeBounds(tour);
  const pad = 0.012;
  const bounds: Bounds = [
    Math.floor((west - pad) * 1000) / 1000,
    Math.floor((south - pad) * 1000) / 1000,
    Math.ceil((east + pad) * 1000) / 1000,
    Math.ceil((north + pad) * 1000) / 1000,
  ];

  const pack = await createPack({
    packId: `pack-${id}`,
    tourId: id,
    packVersion,
    createdAt: tour.generatedAt,
    files: [
      { path: PACK_PATHS.tour, data: tourBytes, kind: 'tour', mediaType: 'application/json', permissions: [FIXTURE] },
      { path: PACK_PATHS.route, data: routeBytes, kind: 'route_overlay', mediaType: 'application/geo+json', permissions: [FIXTURE] },
      { path: PACK_PATHS.bulletin, data: serialize(bulletin(tour, args.refresh)), kind: 'bulletin', mediaType: 'application/json', permissions: [FIXTURE] },
      ...mapFiles(bounds, args.refresh ? 1 : 0),
    ],
  });

  if (isSharedExample) {
    // Guard against drift: the two contract assets must hash exactly as the contract's manifest says.
    const published = JSON.parse(String(await fixture('manifest.json'))) as { assets: Array<{ path: string; sha256: string }> };
    for (const expected of published.assets) {
      const built = pack.manifest.assets.find((asset) => asset.path === expected.path);
      if (built?.sha256 !== expected.sha256) throw new Error(`${expected.path} differs from the fixture published by @wander/contracts`);
    }
  }

  const base_ = join(outDir, id, String(packVersion));
  for (const [path, data] of pack.files) {
    await mkdir(dirname(join(base_, path)), { recursive: true });
    await writeFile(join(base_, path), data);
  }
  await writeFile(join(base_, 'manifest.json'), serialize(pack.manifest));
  catalog.push({
    tourId: id,
    title: tour.title,
    packId: pack.manifest.packId,
    packVersion,
    createdAt: pack.manifest.createdAt,
    bytes: pack.manifest.totalBytes,
    manifestUrl: `${id}/${packVersion}/manifest.json`,
    distanceM: Math.round(totalDistanceM(tour)),
    ascentM: Math.round(tour.stages.reduce((sum, stage) => sum + stage.ascentM, 0)),
    synthetic: tour.synthetic,
    evidence: parsed.outcome,
  });
  console.log(`${id} v${packVersion}: ${pack.manifest.assets.length} assets, ${(pack.manifest.totalBytes / 1024).toFixed(0)} kB, tour ${parsed.outcome}`);
}
await writeFile(join(outDir, 'catalog.json'), serialize({ schema: 'wander.catalog/provisional-c1', tours: catalog }));
