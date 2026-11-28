import { googleSatelliteKey } from './basemaps.ts';

type GoogleWindow = Window & {
  wanderGoogleMapsReady?: () => void;
  gm_authFailure?: () => void;
};

export const authFailures = new Set<() => void>();
let sdk: Promise<typeof google.maps> | undefined;

export function loadMaps(): Promise<typeof google.maps> {
  if (sdk) return sdk;
  if (typeof google !== 'undefined' && google.maps?.Map) return Promise.resolve(google.maps);
  const browser = window as GoogleWindow;
  sdk = new Promise<typeof google.maps>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => fail(), 9000);
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      delete browser.wanderGoogleMapsReady;
      reject(new Error('Google Maps konnte nicht geladen werden.'));
    };
    browser.wanderGoogleMapsReady = () => {
      window.clearTimeout(timer);
      delete browser.wanderGoogleMapsReady;
      resolve(google.maps);
    };
    browser.gm_authFailure = () => {
      for (const onFailure of authFailures) onFailure();
      fail();
    };
    script.async = true;
    script.onerror = fail;
    const query = new URLSearchParams({
      key: googleSatelliteKey, loading: 'async', callback: 'wanderGoogleMapsReady',
      v: 'quarterly', language: 'de', auth_referrer_policy: 'origin',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    document.head.append(script);
  }).catch((error: unknown) => {
    sdk = undefined;
    throw error;
  });
  return sdk;
}
