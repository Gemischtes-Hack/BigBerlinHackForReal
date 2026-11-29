import { describe, expect, it } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import { coveredInsets, NO_FOCUS, showMapFocus, withFocus, type MapFocus } from './focus.ts';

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
});
