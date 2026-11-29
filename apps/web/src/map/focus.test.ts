import { describe, expect, it } from 'vitest';
import type { LayerSpecification, Map as MapLibre, StyleSpecification } from 'maplibre-gl';
import { coveredInsets, FOCUS_MIN_ZOOM, NO_FOCUS, placeFocus, showFrame, showMapFocus, withFocus, type MapFocus } from './focus.ts';

const style: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'land', type: 'background' }] };
const focus: MapFocus = { data: NO_FOCUS, frame: [[7.7, 46], [7.8, 46.1]] };

describe('answer focus on the route map', () => {
  it('leaves a style without a focus as it was', () => {
    expect(withFocus(style, undefined, 'light')).toBe(style);
  });

  it('adds the focus source and its layers on top, empty until an answer', () => {
    const drawn = withFocus(style, null, 'light');
    expect(drawn.sources['focus']).toEqual({ type: 'geojson', data: NO_FOCUS });
    expect(drawn.layers[0]!.id).toBe('land');
    expect(drawn.layers.slice(1).every((layer) => layer.id.startsWith('focus-'))).toBe(true);
  });

  it('keeps the frame clear of the panel that asked', () => {
    const insets = { top: 120, right: 60, bottom: 112, left: 12 };
    expect(coveredInsets(insets, undefined)).toBe(insets);
    expect(coveredInsets(insets, { bottom: 280 })).toEqual({ ...insets, bottom: 280 });
    expect(coveredInsets(insets, { bottom: 40 })).toEqual(insets);
  });

  it('accepts the same focus twice without telling the map again', () => {
    showMapFocus(focus);
    expect(() => showMapFocus(focus)).not.toThrow();
    showMapFocus(null);
  });

  it('puts the stretches right above the route line, names after it stay above them, pins on top', () => {
    const layers = [
      { id: 'land', type: 'background' },
      { id: 'route-line', type: 'line', source: 'route' },
      { id: 'peaks', type: 'symbol', source: 'basemap' },
    ] as LayerSpecification[];
    const ids = placeFocus(layers, 'light').map((layer) => layer.id);
    expect(ids.indexOf('focus-back')).toBe(ids.indexOf('route-line') + 1);
    expect(ids.indexOf('peaks')).toBeGreaterThan(ids.indexOf('focus-exit'));
    expect(ids.at(-1)).toBe('focus-here');
  });

  it('never frames an answer below z11, where the topo map tints the mountains opaque', () => {
    const calls: { kind: string; zoom?: number }[] = [];
    const fake = (zoom: number) =>
      ({
        cameraForBounds: () => ({ center: [9.9, 46.6], zoom }),
        easeTo: (options: { zoom?: number }) => calls.push({ kind: 'ease', zoom: options.zoom }),
        fitBounds: () => calls.push({ kind: 'fit' }),
      }) as unknown as MapLibre;
    showFrame(fake(10.2), focus.frame, { top: 0, right: 0, bottom: 0, left: 0 }, 0);
    showFrame(fake(12.5), focus.frame, { top: 0, right: 0, bottom: 0, left: 0 }, 0);
    expect(calls).toEqual([{ kind: 'ease', zoom: FOCUS_MIN_ZOOM }, { kind: 'fit' }]);
  });
});
