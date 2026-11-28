import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, mix, themeCss, type ThemeName } from './index.ts';

const themes: ThemeName[] = ['light', 'dark'];

describe.each(themes)('%s theme', (name) => {
  const c = colors[name];

  it('keeps body text readable on the inspector and on bare land', () => {
    for (const surface of [c.inspector, c.land]) {
      expect(contrastRatio(c.textPrimary, surface)).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(c.textSecondary, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps hazard and caution text readable on the inspector', () => {
    expect(contrastRatio(c.hazard, c.inspector)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.caution, c.inspector)).toBeGreaterThanOrEqual(4.5);
  });

  it('separates the route and its casing from land', () => {
    expect(contrastRatio(c.route, c.land)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(c.route, c.inspector)).toBeGreaterThanOrEqual(3);
  });
});

describe('themeCss', () => {
  const css = themeCss();

  it('follows system appearance unless the root overrides it', () => {
    expect(css).toContain(`:root { `);
    expect(css).toContain(`--color-land: ${colors.light.land};`);
    expect(css).toContain(`@media (prefers-color-scheme: dark) { :root:not([data-theme="light"])`);
    expect(css).toContain(`:root[data-theme="dark"] { color-scheme: dark; --color-land: ${colors.dark.land};`);
  });

  it('names multi-word roles in kebab case', () => {
    expect(css).toContain('--color-text-primary:');
    expect(css).toContain('--color-text-secondary:');
  });
});

describe('mix', () => {
  it('returns the endpoints at 0 and 1', () => {
    expect(mix('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mix('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });
});
