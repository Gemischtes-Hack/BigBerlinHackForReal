import { describe, expect, it } from 'vitest';
import { BASEMAP_OPTIONS, BASEMAPS, DEFAULT_BASEMAP, withinSwissImagery, type Basemap } from './basemaps.ts';
import type { RouteParts } from './routeData.ts';
import { buildStyle } from './style.ts';

const EMPTY_ROUTE = { line: { coordinates: [] }, others: [], intervals: [], selected: null } as unknown as RouteParts;
const style = (basemap: Basemap, theme: 'light' | 'dark' = 'light') =>
  buildStyle({ theme, basemap, route: EMPTY_ROUTE, contours: null });

describe('basemaps', () => {
  it('opens on the global topographic map and offers every basemap once', () => {
    expect(DEFAULT_BASEMAP).toBe('topo');
    expect(BASEMAP_OPTIONS.map((o) => o.value)).toEqual([...BASEMAPS]);
  });

  it('knows which stages swisstopo covers', () => {
    expect(withinSwissImagery([7.66, 45.97, 7.75, 46.01])).toBe(true); // Zermatt
    expect(withinSwissImagery([11.6, 47.6, 11.9, 47.8])).toBe(false); // Tegernsee
    expect(withinSwissImagery([13.0, 47.0, 13.2, 47.2])).toBe(false); // Hohe Tauern
  });

  it('keeps map credits and limits the default imagery to its region', () => {
    expect(JSON.stringify(style('topo').sources.topo)).toContain('OpenTopoMap');
    expect(style('aerial').sources.aerial).toMatchObject({ bounds: expect.any(Array), attribution: expect.stringContaining('swisstopo') });
    expect(style('aerial').sources.swisstopo).toBeUndefined();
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
