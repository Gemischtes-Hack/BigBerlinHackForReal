import { AppearanceMenu } from '../panels/DisplayControls.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clearLocalAccount, useAccount } from '../account.ts';
import { PhoneHandoff } from '../handoff/PhoneHandoff.tsx';
import { useGuestLimit } from '../handoff/guest-session.ts';
import { useSessionExpired } from '../ui/session.ts';
import { PoweredBy } from '../partners/PoweredBy.tsx';
import { InstallHint } from './InstallHint.tsx';
import { isStandalone } from './standalone.ts';
import './shell.css';
import './standalone.css';
import { activeTourId } from '../tour/planned.ts';

export type Section = 'plan' | 'map' | 'library' | 'companion';
/** Pages reached from the account menu, not from the section nav. */
export type AccountPage = 'profile';

const ICONS: Record<Section, ReactNode> = {
  plan: <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z" />,
  map: <path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20" />,
  library: <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 005.5 21h13a1.5 1.5 0 001.5-1.5V17" />,
  companion: <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0C18.5 15.4 12 21 12 21zm0-8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />,
};

/** The Map tab opens the active tour (the one on the trail or last opened), else the latest planned one. */
function mapHref(): string {
  const id = activeTourId();
  return id ? `#karte/${encodeURIComponent(id)}` : '#karte';
}

const ITEMS: { id: Section; label: string; href: string }[] = [
  { id: 'plan', label: 'Plan', href: '#plan' },
  { id: 'map', label: 'Map', href: '#karte' },
  { id: 'library', label: 'My tours', href: '#/' },
  { id: 'companion', label: 'On the trail', href: '#/unterwegs' },
];

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function AccountMenu({ current }: { current: boolean }) {
  const account = useAccount();
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  // Like the other menus: Escape and a click elsewhere close it.
  useEffect(() => {
    const details = menu.current;
    if (!open || !details) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      details.open = false;
      details.querySelector('summary')?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);
  if (!account) return <span className="shell-account-placeholder" aria-hidden="true" />;
  return (
    <details ref={menu} className="shell-account" data-current={current || undefined} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary aria-label={`Account ${account.email}`}>
        <span className="shell-avatar" aria-hidden="true">
          {account.email.slice(0, 1).toUpperCase()}
        </span>
      </summary>
      <div className="shell-menu" role="menu">
        <p className="shell-menu-label">Signed in as</p>
        <p className="shell-menu-email">{account.guest ? 'Guest' : account.email}</p>
        {/* guest-mode: move this account to a phone; a guest can still sign in to a real account */}
        <PhoneHandoff />
        {account.guest && <a className="shell-menu-link" href="/api/auth/login" role="menuitem">Sign in</a>}
        {account.guest && <a className="shell-menu-link" href="/api/auth/register" role="menuitem">Create a real account</a>}
        {/* trip-supplies: profile questionnaire and "Mein Gear" */}
        <a className="shell-menu-link" href="#profil" role="menuitem" aria-current={current ? 'page' : undefined} onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
          Profile &amp; gear
        </a>
        <PoweredBy />
        <form method="post" action="/api/auth/logout" onSubmit={clearLocalAccount}>
          <button type="submit" role="menuitem">
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}

/** App frame: one header with the sections and the account; pages fill the space below it. */
export function Shell({ active, routeKey, children }: { active: Section | AccountPage; routeKey: string; children: ReactNode }) {
  const main = useRef<HTMLDivElement>(null);
  const expired = useSessionExpired();
  const guestLimit = useGuestLimit();
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [routeKey]);
  return (
    <>
      <header className="shell-header">
        <a className="shell-brand" href="#plan" aria-label="Wander, go to planning">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="var(--color-route)" />
            <path d="M6 23l7-11 4 6 3-4 6 9z" fill="var(--color-inspector)" />
          </svg>
          <span>Wander</span>
        </a>
        <nav className="shell-nav" aria-label="Sections">
          {ITEMS.map((item) => (
            <a
              key={item.id}
              href={item.id === 'map' ? mapHref() : item.href}
              aria-current={item.id === active ? 'page' : undefined}
              // the active tour is often set after this bar rendered (on the trail): read it at the tap
              onClick={item.id === 'map' ? (event) => { event.currentTarget.href = mapHref(); } : undefined}
            >
              <Icon>{ICONS[item.id]}</Icon>
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <div className="shell-actions">
          <AppearanceMenu />
          <AccountMenu current={active === 'profile'} />
        </div>
      </header>
      {guestLimit && <p className="shell-session" role="alert">{guestLimit}</p>}
      {!guestLimit && expired && (
        <p className="shell-session" role="alert">
          Your sign-in has expired.{' '}
          {/* The installed app keeps its own cookies, so there the sign-in stays in the app. */}
          <a href="/api/auth/login" target={isStandalone() ? undefined : '_blank'} rel="noopener">Sign in again</a>
          {' '}– this view stays open.
        </p>
      )}
      <div className="shell-main" ref={main} data-route={active}>{children}</div>
      <InstallHint />
    </>
  );
}
