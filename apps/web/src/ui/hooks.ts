import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { ThemeName } from '@wander/theme';
import { BASEMAPS, DEFAULT_BASEMAP, type Basemap } from '../map/basemaps.ts';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');

/** One sheet layout below this width or height, floating panels above. */
export const COMPACT_QUERY = '(max-width: 879px), (max-height: 559px)';

export type ThemePreference = 'system' | ThemeName;
export type { Basemap };

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    // Storage can be blocked; the preference then lasts for this visit only.
    return fallback;
  }
}

function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* see readStored */
  }
}

function useStored<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => readStored(key, allowed, fallback));
  const channel = `wander:preference:${key}`;
  useEffect(() => {
    const sync = (event: Event) => setValue((event as CustomEvent<T>).detail);
    window.addEventListener(channel, sync);
    return () => window.removeEventListener(channel, sync);
  }, [channel]);
  const update = useCallback((next: T) => {
    store(key, next);
    window.dispatchEvent(new CustomEvent(channel, { detail: next }));
  }, [key, channel]);
  return [value, update] as const;
}

const THEMES = ['system', 'light', 'dark'] as const;
const PANELS = ['glass', 'opaque'] as const;

/** Appearance starts dark and can be overridden per device (light or system). */
export function usePreferences() {
  const [themePreference, setThemePreference] = useStored<ThemePreference>('wander.theme', THEMES, 'dark');
  const [basemap, setBasemap] = useStored<Basemap>('wander.basemap', BASEMAPS, DEFAULT_BASEMAP);
  const [panels, setPanels] = useStored<(typeof PANELS)[number]>('wander.panels', PANELS, 'glass');
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme: ThemeName = themePreference === 'system' ? (systemDark ? 'dark' : 'light') : themePreference;

  useEffect(() => {
    const root = document.documentElement;
    if (themePreference === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', themePreference);
  }, [themePreference]);

  useEffect(() => {
    document.documentElement.setAttribute('data-panels', panels);
  }, [panels]);

  return {
    theme,
    themePreference,
    setThemePreference,
    basemap,
    setBasemap,
    opaquePanels: panels === 'opaque',
    setOpaquePanels: (opaque: boolean) => setPanels(opaque ? 'opaque' : 'glass'),
  };
}
