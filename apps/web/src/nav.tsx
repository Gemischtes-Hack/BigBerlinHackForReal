import './nav.css';

/** Every screen of the web app. The map workspace is the start page. */
export const APP_LINKS = [
  { href: '/', label: 'Karte' },
  { href: '/?forecast=1', label: 'Startcheck' },
  { href: '/#plan', label: 'Tour planen' },
  { href: '/#voice', label: 'Per Sprache planen' },
  { href: '/#/', label: 'Offline-Touren' },
  { href: '/#/unterwegs', label: 'Unterwegs' },
  { href: '/#regional', label: 'Regionale Hinweise' },
] as const;

/** Links to the other screens, for the map's settings popover. */
export function AppLinks() {
  return (
    <nav className="app-links" aria-label="Bereiche">
      {APP_LINKS.filter((link) => link.href !== '/').map((link) => (
        <a key={link.href} href={link.href}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}

/** Strip above every screen except the map, so each screen reaches the others. */
export function AppBar() {
  return (
    <nav className="app-bar" aria-label="Bereiche">
      {APP_LINKS.map((link) => (
        <a key={link.href} href={link.href}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}
