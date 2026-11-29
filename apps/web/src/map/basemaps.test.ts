import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASEMAP_OPTIONS, BASEMAPS, DEFAULT_BASEMAP, type Basemap } from './basemaps.ts';
import type { RouteParts } from './routeData.ts';
import { buildStyle } from './style.ts';
import { withTerrain } from './terrain/terrainStyle.ts';

const EMPTY_ROUTE = { line: { coordinates: [] }, others: [], intervals: [], selected: null } as unknown as RouteParts;
const style = (basemap: Basemap, theme: 'light' | 'dark' = 'light') =>
  buildStyle({ theme, basemap, route: EMPTY_ROUTE, contours: null });

afterEach(() => vi.unstubAllEnvs());

async function satelliteStyle(key: string) {
  vi.stubEnv('VITE_MAPTILER_KEY', key);
  vi.resetModules();
  const { buildStyle } = await import('./style.ts');
  return buildStyle({ theme: 'light', basemap: 'aerial', route: EMPTY_ROUTE, contours: null });
}

describe('basemaps', () => {
  it('opens on the global topographic map and offers every basemap once', () => {
    expect(DEFAULT_BASEMAP).toBe('topo');
    expect(BASEMAP_OPTIONS.map((o) => o.value)).toEqual([...BASEMAPS]);
  });

  it('keeps map credits, uses MapTiler with a key and keyless Esri imagery without one', async () => {
    expect(JSON.stringify(style('topo').sources.topo)).toContain('OpenTopoMap');
    const keyless = (await satelliteStyle('')).sources.aerial;
    expect(keyless).toMatchObject({ type: 'raster', tiles: [expect.stringContaining('server.arcgisonline.com/ArcGIS/rest/services/World_Imagery')] });
    expect(JSON.stringify(keyless)).toContain('Esri, Maxar, Earthstar Geographics');
    expect((await satelliteStyle('test-key')).sources.aerial).toEqual({
      type: 'raster', url: 'https://api.maptiler.com/tiles/satellite-v2/tiles.json?key=test-key', tileSize: 512,
    });
  });

  it('drapes satellite imagery over the same terrain and keeps slope below the route', async () => {
    const base = await satelliteStyle('test-key');
    const draped = withTerrain(base, { camera: '3d', slope: true, theme: 'light', demTiles: 'https://example.test/{z}/{x}/{y}.png' });
    const layers = draped.layers.map(({ id }) => id);
    expect(draped.terrain?.source).toBe('terrain-dem');
    expect(layers.indexOf('aerial')).toBeLessThan(layers.indexOf('slope-classes'));
    expect(layers.indexOf('slope-classes')).toBeLessThan(layers.indexOf('route-line'));
  });

  it('keeps the route above every basemap and dims printed maps in dark mode', () => {
    for (const basemap of BASEMAPS) {
      const ids = style(basemap).layers.map((l) => l.id);
      expect(ids.indexOf('route-line')).toBeGreaterThan(ids.indexOf('route-casing'));
      expect(ids.indexOf('route-casing')).toBeGreaterThan(Math.max(ids.indexOf('topo'), ids.indexOf('aerial')));
    }
    const dark = style('topo', 'dark').layers.find((l) => l.id === 'topo');
    expect(dark?.paint).toMatchObject({ 'raster-brightness-max': expect.any(Number) });
  });

  it('keeps the plain vector map available as an online fallback', () => {
    const simple = style('simple');
    expect(simple.sources.basemap).toBeDefined();
    expect(simple.layers.map((l) => l.id)).toContain('places');
  });
});
