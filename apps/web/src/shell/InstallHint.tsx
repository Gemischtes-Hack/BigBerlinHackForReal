import { useEffect, useState } from 'react';
import { isIosSafari, isStandalone } from './standalone.ts';

const DISMISSED = 'wander.installHint.dismissed';
/** The hint waits a moment, so the first look goes to the app itself. */
const DELAY_MS = 10_000;

function dismissedBefore(): boolean {
  try {
    return localStorage.getItem(DISMISSED) === '1';
  } catch {
    return false;
  }
}

/** iOS Safari's Share symbol: a box with an arrow pointing up. */
function ShareIcon() {
  return (
    <svg className="install-hint-share" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M8.5 10H6.5A1.5 1.5 0 005 11.5v8A1.5 1.5 0 006.5 21h11a1.5 1.5 0 001.5-1.5v-8a1.5 1.5 0 00-1.5-1.5h-2" />
    </svg>
  );
}

/** A small note in iOS Safari (not in the installed app) on how to put Wander on the Home Screen. */
export function InstallHint() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!isIosSafari() || isStandalone() || dismissedBefore()) return;
    const timer = window.setTimeout(() => setShown(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!shown) return null;
  const dismiss = () => {
    setShown(false);
    try {
      localStorage.setItem(DISMISSED, '1');
    } catch { /* Storage may be disabled; the hint then only closes for this visit. */ }
  };
  return (
    <aside className="install-hint" aria-label="Install Wander">
      <img className="install-hint-icon" src="/icons/icon-180.png" alt="" width="36" height="36" />
      <p>
        <strong>Install Wander:</strong> tap Share <ShareIcon /><span className="visually-hidden">(the Share button)</span> → <strong>Add to Home Screen</strong>
      </p>
      <button type="button" className="install-hint-close" onClick={dismiss} aria-label="Dismiss install hint">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </aside>
  );
}
