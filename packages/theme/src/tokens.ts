/**
 * Semantic roles from docs/design.md. Web and native clients map these to
 * their own primitives; nothing here depends on a rendering platform.
 */
export type ThemeName = 'light' | 'dark';

export type ColorRole =
  | 'land'
  | 'contour'
  | 'inspector'
  | 'textPrimary'
  | 'textSecondary'
  | 'route'
  | 'caution'
  | 'hazard';

export type ColorRoles = Readonly<Record<ColorRole, string>>;

export const colors: Readonly<Record<ThemeName, ColorRoles>> = {
  light: {
    land: '#E8EBDE',
    contour: '#AFBEA6',
    inspector: '#FAFBF6',
    textPrimary: '#17231E',
    textSecondary: '#505E55',
    route: '#1C6C50',
    caution: '#925300',
    hazard: '#BD3033',
  },
  dark: {
    land: '#202B27',
    contour: '#506457',
    inspector: '#17221E',
    textPrimary: '#EEF4EC',
    textSecondary: '#B6C6BA',
    route: '#77D7AE',
    caution: '#FFC166',
    hazard: '#FF8181',
  },
};

/** Spacing steps in CSS pixels / density-independent points. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { control: 10, tile: 14, panel: 22, pill: 999 } as const;

/** Smallest pointer target for sheet controls, markers and list rows. */
export const minTouchTarget = 44;

export const typography = {
  family:
    'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  size: { caption: 12, body: 14, label: 16, metric: 20, title: 26 },
  weight: { regular: 400, medium: 500, bold: 650 },
} as const;
