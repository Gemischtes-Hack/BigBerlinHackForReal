import { readFileSync } from 'node:fs';
import { parseTour, type Tour } from '@wander/contracts';
import { describe, expect, it } from 'vitest';
import { hazardInfo, hitOtherStageHazard, placePeaks, PEAKS_PHONE, trekBoundaries, trekGeoJson, type TrekLandmark } from './trek.ts';
import { insertTrekHazards, trekHazards, withTrek } from './trekLayers.ts';

const parsed = parseTour(JSON.parse(readFileSync(new URL('../../public/examples/kesch-trek.tour.json', import.meta.url), 'utf8')));
if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') throw new Error('the Kesch example does not read');
const kesch: Tour = parsed.tour;

describe('trekGeoJson', () => {
  it('draws every stage, the walked one active', () => {
    const trek = trekGeoJson(kesch, 'stage-2');
    const stages = trek.features.filter((feature) => feature.properties.trek === 'stage');
    expect(stages).toHaveLength(4);
    expect(stages.filter((feature) => feature.properties.active).map((feature) => feature.properties.stageId)).toEqual(['stage-2']);
  });

  it('puts the hazard stretches of every stage on the route', () => {
    const trek = trekGeoJson(kesch, 'stage-2');
    const hazards = trek.features.filter((feature) => feature.properties.trek === 'hazard');
    expect(hazards).toHaveLength(kesch.hazards.length);
    expect(new Set(hazards.map((feature) => feature.properties.stageId))).toEqual(new Set(kesch.stages.map((stage) => stage.id)));
    for (const feature of hazards) expect(feature.geometry.coordinates.length).toBeGreaterThanOrEqual(2);
  });

  it('highlights all stages when none is walked', () => {
    expect(trekGeoJson(kesch, null).features.every((feature) => feature.properties.active)).toBe(true);
  });
});

describe('trekBoundaries', () => {
  it('marks the start, the three huts between the stages and the end', () => {
    const pins = trekBoundaries(kesch);
    expect(pins.map((pin) => `${pin.kind}${pin.stage}`)).toEqual(['start1', 'hut2', 'hut3', 'hut4', 'end4']);
    expect(pins[1]!.name).toMatch(/Grialetsch/);
  });
});

describe('hazardInfo', () => {
  it('explains a stretch in short English', () => {
    const info = hazardInfo(kesch, 'hazard-steep-1')!;
    expect(info.kind).toBe('Steep terrain');
    expect(info.severity).toBe('Hazard');
    expect(info.where).toBe('Stage 1, km 0.5–1.3');
    expect(info.detail!.length).toBeLessThanOrEqual(142);
  });
});

describe('placePeaks', () => {
  const project = ([lng, lat]: readonly [number, number] | number[]) => ({ x: (lng! - 9.8) * 4000, y: (46.7 - lat!) * 4000 });
  const peak = (id: string, lng: number, lat: number, elevationM: number): TrekLandmark => ({ id, kind: 'peak', label: id, position: [lng, lat], elevationM });

  it('keeps the higher of two peaks whose triangles would touch', () => {
    const placed = placePeaks([peak('low', 9.85, 46.65, 2800), peak('high', 9.8501, 46.65, 3400)], project, { width: 390, height: 600 });
    expect(placed.map((entry) => entry.landmark.id)).toEqual(['high']);
  });

  it('drops the name, not the triangle, where a name would cover another', () => {
    const placed = placePeaks([peak('a', 9.85, 46.65, 3400), peak('b', 9.856, 46.655, 3000)], project, { width: 390, height: 600 });
    expect(placed.map((entry) => [entry.landmark.id, entry.labelled])).toEqual([['a', true], ['b', false]]);
  });

  it('draws at most a handful on a phone, and leaves out lakes and peaks off screen', () => {
    const many = Array.from({ length: 30 }, (_, i) => peak(`p${i}`, 9.8 + (i % 6) * 0.015, 46.69 - Math.floor(i / 6) * 0.02, 3000 + i));
    const placed = placePeaks([...many, { ...peak('lake', 9.82, 46.68, 2500), kind: 'lake' }, peak('far', 11, 46, 4000)], project, { width: 390, height: 600 });
    expect(placed.length).toBeLessThanOrEqual(PEAKS_PHONE);
    expect(placed[0]!.landmark.id).toBe('p29');
    expect(placed.some((entry) => entry.landmark.id === 'lake' || entry.landmark.id === 'far')).toBe(false);
  });
});

describe('trek layers', () => {
  it('a tap near a hazard on another stage finds it', () => {
    const trek = trekGeoJson(kesch, 'stage-1');
    const target = trek.features.find((feature) => feature.properties.trek === 'hazard' && !feature.properties.active)!;
    const project = ([lng, lat]: readonly number[]) => ({ x: lng! * 1e5, y: lat! * 1e5 });
    const [lng, lat] = target.geometry.coordinates[0]!;
    const hit = hitOtherStageHazard(trek, project, { x: lng! * 1e5 + 5, y: lat! * 1e5 }, 24);
    expect(hit?.stageId).toBe(target.properties.stageId);
  });

  it('puts hazards above an answer’s stretches and below its pins', () => {
    const layers = [
      { id: 'route', type: 'line', source: 'tour' },
      { id: 'focus-ahead', type: 'line', source: 'focus' },
      { id: 'focus-here', type: 'circle', source: 'focus' },
    ] as Parameters<typeof insertTrekHazards>[0];
    const ids = insertTrekHazards(layers, trekHazards('light')).map((layer) => layer.id);
    expect(ids.indexOf('trek-hazards')).toBeGreaterThan(ids.indexOf('focus-ahead'));
    expect(ids.indexOf('trek-hazards')).toBeLessThan(ids.indexOf('focus-here'));
  });

  it('adds the other stages’ hazards to the Karte style after the dimmed stages', () => {
    const style = { version: 8, sources: {}, layers: [{ id: 'route-others', type: 'line', source: 'route-others' }, { id: 'route-line', type: 'line', source: 'route' }] } as unknown as Parameters<typeof withTrek>[0];
    const ids = withTrek(style, trekGeoJson(kesch, 'stage-2'), 'dark').layers.map((layer) => layer.id);
    expect(ids).toEqual(['route-others', 'trek-hazards-casing', 'trek-hazards', 'route-line']);
  });
});
