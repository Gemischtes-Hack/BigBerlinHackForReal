import { describe, expect, it } from 'vitest';
import { isExternal, isIosSafari, offlineStartHash } from './standalone.ts';

const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1';
const SAFARI_IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36';

describe('install hint audience', () => {
  it('is Safari on iPhone and iPad only', () => {
    expect(isIosSafari({ userAgent: SAFARI_IPHONE, maxTouchPoints: 5 })).toBe(true);
    expect(isIosSafari({ userAgent: SAFARI_IPAD, maxTouchPoints: 5 })).toBe(true);
    expect(isIosSafari({ userAgent: SAFARI_IPAD, maxTouchPoints: 0 })).toBe(false);
    expect(isIosSafari({ userAgent: CHROME_IPHONE, maxTouchPoints: 5 })).toBe(false);
    expect(isIosSafari({ userAgent: CHROME_ANDROID, maxTouchPoints: 5 })).toBe(false);
  });
});

describe('links in the installed app', () => {
  const origin = 'https://wander.example';
  it('opens other sites outside and keeps app routes inside', () => {
    expect(isExternal('https://www.openstreetmap.org/copyright', origin)).toBe(true);
    expect(isExternal('/api/auth/login', origin)).toBe(false);
    expect(isExternal('#karte', origin)).toBe(false);
    expect(isExternal('https://wander.example/model', origin)).toBe(false);
    expect(isExternal('tel:112', origin)).toBe(false);
    expect(isExternal('mailto:hi@example.org', origin)).toBe(false);
  });
});

describe('offline start', () => {
  it('opens the saved tours without signal and leaves explicit routes alone', () => {
    expect(offlineStartHash({ hash: '', search: '?source=homescreen' }, false)).toBe('#/');
    expect(offlineStartHash({ hash: '', search: '?source=homescreen' }, true)).toBeUndefined();
    expect(offlineStartHash({ hash: '#/unterwegs', search: '' }, false)).toBeUndefined();
    expect(offlineStartHash({ hash: '', search: '?example=shared' }, false)).toBeUndefined();
  });
});
