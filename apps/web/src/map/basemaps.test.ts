import { describe, expect, it } from 'vitest';
import { BASEMAP_OPTIONS, BASEMAPS, DEFAULT_BASEMAP, touchesSwitzerland } from './basemaps.ts';
import type { RouteParts } from './routeData.ts';
import { buildStyle } from './style.ts';

const EMPTY_ROUTE = { line: { coordinates: [] }, others: [], intervals: [], selected: null } as unknown as RouteParts;
const style = (basemap: (typeof BASEMAPS)[number], theme: 'light' | 'dark' = 'light') =>
  buildStyle({ theme, basemap, route: EMPTY_ROUTE, contours: null });

describe('basemaps', () => {
  it('opens on the global topographic map and offers every basemap once', () => {
    expect(DEFAULT_BASEMAP).toBe('topo');
    expect(BASEMAP_OPTIONS.map((o) => o.value)).toEqual([...BASEMAPS]);
  });

  it('knows which stages swisstopo covers', () => {
    expect(touchesSwitzerland([7.66, 45.97, 7.75, 46.01])).toBe(true); // Zermatt
    expect(touchesSwitzerland([11.6, 47.6, 11.9, 47.8])).toBe(false); // Tegernsee
    expect(touchesSwitzerland([13.0, 47.0, 13.2, 47.2])).toBe(false); // Hohe Tauern
  });

  it('draws topo and swisstopo as printed maps with a credit for every source', () => {
    const topo = style('topo');
    expect(topo.layers.map((l) => l.id)).toContain('topo');
    expect(topo.sources.basemap).toBeUndefined();
    expect(JSON.stringify(topo.sources.topo)).toContain('OpenTopoMap');

    const swiss = style('swisstopo');
    const ids = swiss.layers.map((l) => l.id);
    // The topographic map lies underneath, so swisstopo falls back to it outside Switzerland.
    expect(ids.indexOf('topo')).toBeLessThan(ids.indexOf('swisstopo'));
    expect(swiss.sources.swisstopo).toMatchObject({ bounds: expect.any(Array), attribution: expect.stringContaining('swisstopo') });
  });

  it('keeps the route above every basemap and dims printed maps in dark mode', () => {
    for (const basemap of BASEMAPS) {
      const ids = style(basemap).layers.map((l) => l.id);
      expect(ids.indexOf('route-line')).toBeGreaterThan(ids.indexOf('route-casing'));
      expect(ids.indexOf('route-casing')).toBeGreaterThan(Math.max(ids.indexOf('topo'), ids.indexOf('swisstopo'), ids.indexOf('aerial')));
    }
    const dark = style('topo', 'dark').layers.find((l) => l.id === 'topo');
    expect(dark?.paint).toMatchObject({ 'raster-brightness-max': expect.any(Number) });
  });

  it('keeps the plain vector map with its own labels as "Einfach"', () => {
    const simple = style('simple');
    expect(simple.sources.basemap).toBeDefined();
    expect(simple.layers.map((l) => l.id)).toContain('places');
  });
});
