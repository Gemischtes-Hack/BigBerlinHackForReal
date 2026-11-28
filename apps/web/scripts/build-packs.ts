/**
 * Builds the prepared example packs as static files:
 *
 *   <out>/catalog.json
 *   <out>/<tourId>/<version>/manifest.json
 *   <out>/<tourId>/<version>/<asset path>
 *
 * Usage: node scripts/build-packs.ts [--out public/packs] [--tours id=Title,…] [--refresh-hours 6]
 *
 * Output is deterministic and not committed. Until tour-contract (#1) merges,
 * the tour comes from scripts/lib/example-tour.ts.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { createPack, packBytes } from '@wander/offline';
import type { PackFile, SourcePermission } from '@wander/offline';

import { MAP_SCHEMA } from '../src/offline/provisional-tour.ts';
import type { MapDescriptor } from '../src/offline/provisional-tour.ts';
import { buildExampleTour } from './lib/example-tour.ts';
import { TILE_SIZE, renderDemTile, renderMapTile, tilesCovering } from './lib/terrain.ts';
import type { Bounds } from './lib/terrain.ts';

const { values: args } = parseArgs({
  options: {
    out: { type: 'string', default: 'public/packs' },
    tours: { type: 'string', default: 'zermatt-schwarzsee=Zermatt → Schwarzsee' },
    'refresh-hours': { type: 'string', default: '0' },
  },
});

const BOUNDS: Bounds = [7.69, 45.978, 7.77, 46.034];
const MAP_ZOOMS = [11, 12, 13, 14, 15];
const DEM_ZOOMS = [10, 11, 12, 13];

/** Rights of everything in the example pack. Each real provider needs its own confirmed entry before it ships. */
const SOURCES: Record<string, SourcePermission> = {
  'example-tour': {
    provider: 'Wander (synthetisches Beispiel)',
    license: 'CC0-1.0',
    attribution: 'Beispieltour: erfundene Daten, Team Gemischtes Hack',
    offlineUse: 'redistributable',
  },
  'synthetic-terrain': {
    provider: 'Wander (synthetisches Gelände)',
    license: 'CC0-1.0',
    attribution: 'Karte und Gelände: aus einer Formel erzeugt, keine Vermessungsdaten',
    offlineUse: 'redistributable',
  },
};

const json = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value)}\n`);

function terrainFiles(): PackFile[] {
  const files: PackFile[] = [];
  for (const zoom of MAP_ZOOMS) {
    for (const { z, x, y } of tilesCovering(BOUNDS, zoom)) {
      files.push({ path: `tiles/map/${z}/${x}/${y}.png`, data: renderMapTile(z, x, y), mediaType: 'image/png', role: 'map', source: 'synthetic-terrain' });
    }
  }
  for (const zoom of DEM_ZOOMS) {
    for (const { z, x, y } of tilesCovering(BOUNDS, zoom)) {
      files.push({ path: `tiles/dem/${z}/${x}/${y}.png`, data: renderDemTile(z, x, y), mediaType: 'image/png', role: 'terrain', source: 'synthetic-terrain' });
    }
  }
  return files;
}

const mapDescriptor: MapDescriptor = {
  schema: MAP_SCHEMA,
  bounds: BOUNDS,
  basemap: { tiles: 'tiles/map/{z}/{x}/{y}.png', tileSize: TILE_SIZE, minzoom: MAP_ZOOMS[0]!, maxzoom: MAP_ZOOMS.at(-1)! },
  terrain: { tiles: 'tiles/dem/{z}/{x}/{y}.png', tileSize: TILE_SIZE, minzoom: DEM_ZOOMS[0]!, maxzoom: DEM_ZOOMS.at(-1)!, encoding: 'terrarium' },
  notice: 'Synthetisches Gelände, keine Vermessungsdaten.',
};

const outDir = resolve(args.out);
const refreshHours = Number(args['refresh-hours']);
const tiles = terrainFiles();
const catalog = [];

await rm(outDir, { recursive: true, force: true });
for (const spec of args.tours.split(',')) {
  const [id, title] = spec.split('=');
  const tour = buildExampleTour({ id: id!, ...(title ? { title } : {}), refreshHours });
  const snapshotAt = tour.evidence.find((item) => item.retrievedAt)?.retrievedAt ?? tour.departure;
  const pack = await createPack({
    tourId: tour.id,
    title: tour.title,
    createdAt: snapshotAt,
    sources: SOURCES,
    files: [
      { path: 'tour.json', data: json(tour), mediaType: 'application/json', role: 'tour', source: 'example-tour' },
      { path: 'map.json', data: json(mapDescriptor), mediaType: 'application/json', role: 'map-descriptor', source: 'synthetic-terrain' },
      ...tiles,
    ],
  });
  const base = join(outDir, tour.id, pack.manifest.version);
  for (const [path, data] of pack.files) {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), data);
  }
  await writeFile(join(base, 'manifest.json'), json(pack.manifest));
  catalog.push({
    tourId: tour.id,
    title: tour.title,
    version: pack.manifest.version,
    createdAt: pack.manifest.createdAt,
    bytes: packBytes(pack.manifest),
    manifestUrl: `${tour.id}/${pack.manifest.version}/manifest.json`,
    distanceM: tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0),
    ascentM: tour.stages.reduce((sum, stage) => sum + stage.ascentM, 0),
    synthetic: tour.synthetic,
  });
  console.log(`${tour.id} ${pack.manifest.version}: ${pack.manifest.assets.length} assets, ${(packBytes(pack.manifest) / 1024).toFixed(0)} kB`);
}
await writeFile(join(outDir, 'catalog.json'), json({ schema: 'wander.catalog/provisional-c1', tours: catalog }));
