import type { ReactNode } from 'react';
import { useAccount } from '../account.ts';
import './shell.css';

export type Section = 'plan' | 'map' | 'library' | 'companion' | 'regional';
/** Pages reached from the account menu, not from the section nav. */
export type AccountPage = 'profile';

const ICONS: Record<Section, ReactNode> = {
  plan: <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z" />,
  map: <path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20" />,
  library: <path d="M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 005.5 21h13a1.5 1.5 0 001.5-1.5V17" />,
  companion: <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0C18.5 15.4 12 21 12 21zm0-8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />,
  regional: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.4 3.8 5.4 3.8 9s-1.3 6.6-3.8 9c-2.5-2.4-3.8-5.4-3.8-9S9.5 5.4 12 3z" />,
};

const ITEMS: { id: Section; label: string; href: string }[] = [
  { id: 'plan', label: 'Planen', href: '#plan' },
  { id: 'map', label: 'Karte', href: '#karte' },
  { id: 'library', label: 'Meine Touren', href: '#/' },
  { id: 'companion', label: 'Unterwegs', href: '#/unterwegs' },
  { id: 'regional', label: 'Regionen', href: '#regional' },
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
  if (!account) return <span className="shell-account-placeholder" aria-hidden="true" />;
  return (
    <details className="shell-account" data-current={current || undefined}>
      <summary aria-label={`Konto ${account.email}`}>
        <span className="shell-avatar" aria-hidden="true">
          {account.email.slice(0, 1).toUpperCase()}
        </span>
      </summary>
      <div className="shell-menu" role="menu">
        <p className="shell-menu-label">Angemeldet als</p>
        <p className="shell-menu-email">{account.email}</p>
        {/* trip-supplies: profile questionnaire and "Mein Gear" */}
        <a className="shell-menu-link" href="#profil" role="menuitem" aria-current={current ? 'page' : undefined} onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
          Profil &amp; Gear
        </a>
        <form method="post" action="/api/auth/logout">
          <button type="submit" role="menuitem">
            Abmelden
          </button>
        </form>
      </div>
    </details>
  );
}

/** App frame: one header with the sections and the account; pages fill the space below it. */
export function Shell({ active, children }: { active: Section | AccountPage; children: ReactNode }) {
  return (
    <>
      <header className="shell-header">
        <a className="shell-brand" href="#plan" aria-label="Wander, zur Planung">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="var(--color-route)" />
            <path d="M6 23l7-11 4 6 3-4 6 9z" fill="var(--color-inspector)" />
          </svg>
          <span>Wander</span>
        </a>
        <nav className="shell-nav" aria-label="Bereiche">
          {ITEMS.map((item) => (
            <a key={item.id} href={item.href} aria-current={item.id === active ? 'page' : undefined}>
              <Icon>{ICONS[item.id]}</Icon>
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <AccountMenu current={active === 'profile'} />
      </header>
      <div className="shell-main">{children}</div>
    </>
  );
}
