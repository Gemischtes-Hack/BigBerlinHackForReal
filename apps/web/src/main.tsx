import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { requireAccount } from './account.ts';
// field-companion: companion screen under #/unterwegs.
import { Companion } from './companion/ui/Companion.tsx';
// offline-tours: registers the service worker and names downloads the last session left unfinished.
import { OfflineApp, startOffline } from './offline/index.ts';
// route-planning: the planner lives under #plan (voice input included).
import { PlanningPanel } from './planning/PlanningPanel.tsx';
import { RegionalPage } from './regional/RegionalPage.tsx';
import { Shell, type AccountPage, type Section } from './shell/Shell.tsx';
// trip-supplies: profile, "Mein Gear" and the TripSupplies Probelauf under #profil.
import { ProfilePage } from './supplies/ProfilePage.tsx';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

void startOffline();
// user-accounts: online without a session → sign-in page; offline the app opens as before.
void requireAccount();

/**
 * Hash routes: `#plan` planner, `#karte[/<id>]` map with a planned tour (else
 * the last one, else the example), `#/…` offline library and saved tours,
 * `#/unterwegs` companion, `#regional` coverage, `#profil` profile and gear.
 */
function route(hash: string): { section: Section | AccountPage; page: React.ReactNode } {
  if (hash.startsWith('#profil')) return { section: 'profile', page: <ProfilePage /> };
  if (hash.startsWith('#plan') || hash === '#voice') return { section: 'plan', page: <PlanningPanel /> };
  if (hash.startsWith('#regional')) return { section: 'regional', page: <RegionalPage /> };
  if (hash === '#/unterwegs') return { section: 'companion', page: <Companion /> };
  if (hash.startsWith('#/')) return { section: 'library', page: <OfflineApp /> };
  const id = hash.startsWith('#karte/') ? decodeURIComponent(hash.slice('#karte/'.length)) : undefined;
  return { section: 'map', page: <App key={id ?? 'latest'} tourId={id} /> };
}

function Root() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const { section, page } = route(hash);
  return <Shell active={section}>{page}</Shell>;
}

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
