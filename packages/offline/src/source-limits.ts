/**
 * Providers whose terms limit how long their values may be kept. Google Maps
 * Platform allows hourly forecasts to be cached for one hour, so a saved pack
 * keeps the source and time but stops showing the values after that.
 */
export const STORAGE_LIMIT_MS: Readonly<Record<string, number>> = { 'google-weather': 3_600_000 };

export function storedValuesUsable(evidence: { provider: { id: string }; checkedAt: string }, now: Date | number | string): boolean {
  const limit = STORAGE_LIMIT_MS[evidence.provider.id];
  if (limit === undefined) return true;
  const nowMs = typeof now === 'number' ? now : typeof now === 'string' ? Date.parse(now) : now.getTime();
  return nowMs - Date.parse(evidence.checkedAt) <= limit;
}
