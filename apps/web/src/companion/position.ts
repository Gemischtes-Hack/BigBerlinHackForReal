import type { LocationStatus, MeasuredPosition } from '@wander/offline/companion';

// The device position for the companion. Consent is asked by the browser;
// raw coordinates stay in memory and are never logged or stored.

export interface LocationReading {
  location: MeasuredPosition | null;
  /** Set while `location` is null. */
  status?: LocationStatus;
}

type Geo = Pick<Geolocation, 'watchPosition' | 'clearWatch'>;

const PERMISSION_DENIED = 1;

export function toMeasured(position: GeolocationPosition): MeasuredPosition {
  return {
    position: [position.coords.longitude, position.coords.latitude],
    accuracyM: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
    measuredAt: new Date(position.timestamp).toISOString(),
  };
}

/**
 * Watches the position and reports every change. A later error keeps the last
 * fix, which then ages visibly; a denial clears it.
 */
export function watchLocation(
  onChange: (reading: LocationReading) => void,
  geo: Geo | undefined = globalThis.navigator?.geolocation,
): () => void {
  if (geo === undefined) {
    onChange({ location: null, status: 'unavailable' });
    return () => {};
  }
  let last: MeasuredPosition | null = null;
  onChange({ location: null, status: 'pending' });
  const id = geo.watchPosition(
    (position) => {
      last = toMeasured(position);
      onChange({ location: last });
    },
    (error) => {
      if (error.code === PERMISSION_DENIED) last = null;
      onChange(
        last
          ? { location: last }
          : { location: null, status: error.code === PERMISSION_DENIED ? 'denied' : 'unavailable' },
      );
    },
    { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
  );
  return () => geo.clearWatch(id);
}
