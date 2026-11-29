import { describe, expect, it } from 'vitest';
import { buildStyle, SOURCES } from '../style.ts';
import { TERRAIN_EXAGGERATION, TERRAIN_SOURCE, withTerrain } from './terrainStyle.ts';

const route = { line: { coordinates: [[9.8, 46.6], [9.9, 46.62]] as [number, number][], at: [0, 8000], totalM: 8000 }, others: [], intervals: [], selected: null };
const contours = { demTiles: 'dem-shared://{z}/{x}/{y}', contourTiles: 'dem-contour://{z}/{x}/{y}' };
const base = (theme: 'light' | 'dark' = 'light') => buildStyle({ theme, basemap: 'simple', route, contours });

describe('3D terrain style', () => {
  it('raises the surface from the keyless elevation tiles with a sky above it', () => {
    const style = withTerrain(base(), { camera: '3d', slope: false, theme: 'light', demTiles: contours.demTiles });
    expect(style.terrain).toEqual({ source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
    expect(TERRAIN_EXAGGERATION).toBeGreaterThanOrEqual(1.3);
    expect(TERRAIN_EXAGGERATION).toBeLessThanOrEqual(1.5);
    // Loaded by MapLibre directly, not queued behind the contour worker.
    expect(style.sources[TERRAIN_SOURCE]).toMatchObject({ type: 'raster-dem', encoding: 'terrarium', tiles: [SOURCES.elevation.tiles] });
    expect(style.sky?.['sky-color']).toBeDefined();
    const shade = style.layers.find((layer) => layer.type === 'hillshade');
    expect(shade?.paint).toMatchObject({ 'hillshade-exaggeration': 0.5 });
  });

  it('keeps the flat map free of terrain and sky', () => {
    const style = withTerrain(base('dark'), { camera: '2d', slope: false, theme: 'dark', demTiles: contours.demTiles });
    expect(style.terrain).toBeUndefined();
    expect(style.sky).toBeUndefined();
    expect(style.sources[TERRAIN_SOURCE]).toBeUndefined();
  });

  it('gives the dark theme a dark sky', () => {
    const style = withTerrain(base('dark'), { camera: '3d', slope: false, theme: 'dark', demTiles: contours.demTiles });
    expect(style.sky?.['sky-color']).not.toBe(withTerrain(base(), { camera: '3d', slope: false, theme: 'light', demTiles: contours.demTiles }).sky?.['sky-color']);
  });
});
