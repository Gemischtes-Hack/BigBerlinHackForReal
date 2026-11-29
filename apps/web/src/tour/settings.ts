import { TourSettingsSchema, type TourSettings } from '@wander/contracts';

/**
 * The account's start shift and stage per tour, as last read from or sent to
 * the server. Kept on the device so the field view opens the chosen stage
 * without network. The account is the store of record.
 */
const KEY = 'wander.tour-settings.v1';
export const TOUR_SETTINGS_CHANGED = 'wander:tour-settings-changed';

function read(): Record<string, TourSettings> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, TourSettings>) : {};
  } catch {
    return {};
  }
}

export function storedTourSettings(tourId: string): TourSettings | undefined {
  const parsed = TourSettingsSchema.safeParse(read()[tourId]);
  return parsed.success ? parsed.data : undefined;
}

export function rememberTourSettings(tourId: string, settings: TourSettings): void {
  const previous = read()[tourId];
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [tourId]: settings }));
  } catch {
    // Full or blocked storage: the account still has the settings.
  }
  if (JSON.stringify(previous) !== JSON.stringify(settings)) {
    window.dispatchEvent(new CustomEvent(TOUR_SETTINGS_CHANGED, { detail: { tourId } }));
  }
}
