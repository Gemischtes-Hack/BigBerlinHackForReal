/**
 * Home Screen app behaviour: knows whether Wander runs as an installed app,
 * opens other sites in the browser and starts on the saved tours when offline.
 */

type IosNavigator = Navigator & { standalone?: boolean };

/** True when started from the Home Screen (iOS) or as an installed web app (other browsers). */
export function isStandalone(win: Window = window): boolean {
  return win.matchMedia?.('(display-mode: standalone)').matches === true || (win.navigator as IosNavigator).standalone === true;
}

/**
 * Safari on iPhone or iPad, where "Add to Home Screen" lives in the Share menu.
 * Chrome, Firefox and Edge on iOS name themselves in the user agent and are left out.
 */
export function isIosSafari(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean {
  const ua = nav.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
  return ios && /WebKit/.test(ua) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|DuckDuckGo/.test(ua);
}

/** A link to another site: opened in Safari instead of replacing the installed app. */
export function isExternal(href: string, origin: string): boolean {
  try {
    const url = new URL(href, origin);
    return /^https?:$/.test(url.protocol) && url.origin !== origin;
  } catch {
    return false;
  }
}

/** Without signal and without a route, the Home Screen start opens the saved tours (`#/`) instead of the planner. */
export function offlineStartHash(loc: Pick<Location, 'hash' | 'search'>, online: boolean): string | undefined {
  if (online || loc.hash) return undefined;
  const query = new URLSearchParams(loc.search);
  return query.has('forecast') || query.has('example') ? undefined : '#/';
}

export function startStandalone(): void {
  const standalone = isStandalone();
  document.documentElement.toggleAttribute('data-standalone', standalone);
  const hash = offlineStartHash(location, navigator.onLine);
  if (hash) history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
  if (!standalone) return;
  // Links to other sites open in Safari; routes of the app stay in the app.
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement) || link.target) return;
      if (!isExternal(link.href, location.origin)) return;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    },
    true,
  );
}
