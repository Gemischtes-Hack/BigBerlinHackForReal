import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import Fastify from 'fastify';
import { parseTour, positionAt } from '@wander/contracts';
import { completeExampleTour } from '@wander/contracts/fixtures';
import { annotateLine, clearEnrichCaches, corridorQuery, enrichTour, parseCorridor } from '../src/planning/enrich.ts';
import { decodePng } from '../src/planning/png.ts';
import { registerPlanningRoutes } from '../src/planning/routes.ts';
import { configFromEnv } from '../src/planning/providers.ts';

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), body])) >>> 0, 0);
  return Buffer.concat([head, body, crc]);
}

/** A 256×256 RGB Terrarium tile whose height is `height(x, y)` metres; rows use filter `filter`. */
function terrariumPng(height: (x: number, y: number) => number, filter = 0): Uint8Array {
  const rows: number[] = [];
  let previous: number[] = new Array(256 * 3).fill(0);
  for (let y = 0; y < 256; y += 1) {
    const row: number[] = [];
    for (let x = 0; x < 256; x += 1) {
      const v = height(x, y) + 32768;
      row.push(Math.floor(v / 256), Math.floor(v % 256), Math.round((v % 1) * 256));
    }
    rows.push(filter, ...(filter === 2 ? row.map((value, i) => (value - (previous[i] ?? 0) + 256) & 0xff) : row));
    previous = row;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows))),
    chunk('IEND', new Uint8Array()),
  ]);
}

test('the PNG reader decodes filtered RGB rows exactly', () => {
  const image = decodePng(terrariumPng((x, y) => 1000 + x + y, 2));
  assert.equal(image.width, 256);
  assert.equal(image.channels, 3);
  const at = (x: number, y: number) => {
    const p = (y * 256 + x) * 3;
    return image.data[p]! * 256 + image.data[p + 1]! + image.data[p + 2]! / 256 - 32768;
  };
  assert.equal(at(0, 0), 1000);
  assert.equal(at(10, 20), 1030);
  assert.throws(() => decodePng(new Uint8Array([1, 2, 3])));
});

const tour = completeExampleTour;
const stage1 = tour.stages[0]!;
const mid = positionAt(stage1, stage1.distanceM / 2);
const overpass = {
  elements: [
    { type: 'way', id: 1, tags: { highway: 'path', sac_scale: 'demanding_mountain_hiking' }, geometry: stage1.geometry.coordinates.map(([lon, lat]) => ({ lon, lat })) },
    { type: 'node', id: 2, lat: mid[1] + 0.0015, lon: mid[0], tags: { tourism: 'alpine_hut', name: 'Testhütte', ele: '2100', opening_hours: 'Jun-Sep' } },
    { type: 'node', id: 3, lat: mid[1], lon: mid[0] + 0.0002, tags: { amenity: 'drinking_water' } },
  ],
};

/** Overpass and elevation tiles answer; the slope is a gentle 10 %. */
function stub(calls: string[], options: { overpassDown?: boolean; demDown?: boolean } = {}) {
  return async (url: string): Promise<Response> => {
    calls.push(url);
    if (url.includes('interpreter')) {
      if (options.overpassDown) return new Response('busy', { status: 504 });
      return new Response(JSON.stringify(overpass), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('terrarium')) {
      if (options.demDown) throw new TypeError('fetch failed');
      return new Response(terrariumPng((x) => 1600 + x * 1.3));
    }
    throw new Error(`unexpected ${url}`);
  };
}

test('corridor query and answer parsing', () => {
  const query = corridorQuery([stage1.geometry.coordinates]);
  assert.match(query, /sac_scale/);
  assert.match(query, /relation\["natural"~"\^\(glacier\|scree\|bare_rock\)\$"\]\(\d+\.\d+,\d+\.\d+,/);
  assert.doesNotMatch(query, /around:/);
  const parsed = parseCorridor({
    elements: [
      ...overpass.elements,
      { type: 'way', id: 9, tags: { natural: 'glacier', name: 'G' }, geometry: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }, { lon: 1, lat: 1 }, { lon: 0, lat: 0 }] },
    ],
  });
  assert.equal(parsed.ways.length, 1);
  assert.equal(parsed.places.length, 2);
  assert.equal(parsed.areas[0]?.kind, 'glacier');
  assert.throws(() => parseCorridor({}));
});

test('enrichTour adds hazards, places and their sources, and the tour still validates', async () => {
  const calls: string[] = [];
  const enriched = await enrichTour(tour, { fetch: stub(calls) as never, now: () => Date.parse('2026-11-28T12:00:00Z'), timeoutMs: 5000 });
  assert.ok(calls.some((url) => url.includes('interpreter')));
  assert.ok(calls.some((url) => url.includes('terrarium/13/')));
  const parsed = parseTour(JSON.parse(JSON.stringify(enriched)));
  assert.ok(parsed.outcome === 'complete' || parsed.outcome === 'partial');
  const terrain = enriched.hazards.filter((hazard) => hazard.id.startsWith('terrain-') && hazard.stageId === 'stage-1');
  assert.ok(terrain.some((hazard) => hazard.category === 'exposure' && hazard.severity === 'caution'), JSON.stringify(terrain));
  assert.ok(!terrain.some((hazard) => hazard.category === 'steep_trail'), 'a 10 % slope is not steep');
  assert.deepEqual(enriched.pois?.map((poi) => poi.kind).sort(), ['hut', 'water']);
  assert.equal(enriched.pois?.find((poi) => poi.kind === 'hut')?.details?.openingHours, 'Jun-Sep');
  assert.equal(enriched.evidence.find((entry) => entry.id === 'terrain-dem')?.status, 'ok');
});

test('enrichTour never fails a tour: unreachable sources become nicht geprüft', async () => {
  clearEnrichCaches();
  const enriched = await enrichTour(tour, { fetch: stub([], { overpassDown: true, demDown: true }) as never, now: () => Date.parse('2026-11-28T12:00:00Z'), timeoutMs: 3000 });
  assert.equal(parseTour(JSON.parse(JSON.stringify(enriched))).outcome, 'partial');
  assert.deepEqual(
    enriched.evidence.filter((entry) => ['terrain-osm', 'terrain-dem', 'places-osm'].includes(entry.id)).map((entry) => entry.status),
    ['unavailable', 'unavailable', 'unavailable'],
  );
  assert.ok(enriched.unassessed.some((entry) => entry.evidenceId === 'terrain-osm' && entry.reason.startsWith('Gelände nicht geprüft')));
  assert.deepEqual(enriched.pois, []);
});

test('POST /planning/enrich and /planning/annotate use the same path', async () => {
  clearEnrichCaches();
  const app = Fastify();
  registerPlanningRoutes(app, { config: { ...configFromEnv({}), timeoutMs: 5000 }, fetch: stub([]) as never, now: () => Date.parse('2026-11-28T12:00:00Z') });
  const enriched = await app.inject({ method: 'POST', url: '/planning/enrich', payload: { tour } });
  assert.equal(enriched.statusCode, 200, enriched.body);
  assert.ok(enriched.json().tour.pois.length >= 1);
  const bad = await app.inject({ method: 'POST', url: '/planning/enrich', payload: { tour: { schema: 'wander.tour', schemaVersion: '1.1.0' } } });
  assert.equal(bad.statusCode, 422);

  const coordinates = stage1.geometry.coordinates.map(([lon, lat]) => [lon, lat, 1600]);
  const annotated = await app.inject({ method: 'POST', url: '/planning/annotate', payload: { coordinates } });
  assert.equal(annotated.statusCode, 200, annotated.body);
  const body = annotated.json();
  assert.ok(body.hazards.some((hazard: { category: string }) => hazard.category === 'exposure'));
  assert.ok(body.pois.some((poi: { kind: string }) => poi.kind === 'hut'));
  assert.deepEqual(body.unchecked, []);
  const invalid = await app.inject({ method: 'POST', url: '/planning/annotate', payload: { coordinates: [[1, 2]] } });
  assert.equal(invalid.statusCode, 400);
  clearEnrichCaches();
  const direct = await annotateLine(stage1.geometry.coordinates, { fetch: stub([], { overpassDown: true }) as never, now: Date.now, timeoutMs: 3000 });
  assert.equal(direct.unchecked.length, 1);
});

test('when every Overpass server fails, a recent answer for the same area (planner line) fills the saved tour', async () => {
  clearEnrichCaches();
  const at = () => Date.parse('2026-11-28T12:00:00Z');
  const line = tour.stages.flatMap((stage) => stage.geometry.coordinates);
  await annotateLine(line, { fetch: stub([]) as never, now: at, timeoutMs: 5000 });
  const enriched = await enrichTour(tour, { fetch: stub([], { overpassDown: true }) as never, now: at, timeoutMs: 3000 });
  assert.deepEqual(enriched.pois?.map((poi) => poi.kind).sort(), ['hut', 'water']);
  // Older than 30 minutes: not used, the tour says what was not checked.
  const later = await enrichTour(tour, { fetch: stub([], { overpassDown: true }) as never, now: () => at() + 31 * 60_000, timeoutMs: 3000 });
  assert.equal(later.pois?.length ?? 0, 0);
});
