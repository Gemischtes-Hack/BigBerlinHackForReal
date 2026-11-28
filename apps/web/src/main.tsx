import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { requireAccount } from './account.ts';
// field-companion: companion screen under #/unterwegs.
import { Companion } from './companion/ui/Companion.tsx';
// offline-tours: registers the service worker and names downloads the last session left unfinished.
import { OfflineApp, startOffline } from './offline/index.ts';
// route-planning: the planner lives under #plan.
import { PlanningPanel } from './planning/PlanningPanel.tsx';
import { RegionalPage } from './regional/RegionalPage.tsx';
import './styles.css';
// voice-input: standalone voice planning page under `#voice`.
import { VoicePlanner } from './voice/VoicePlanner.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

void startOffline();
// user-accounts: online without a session → sign-in page; offline the app opens as before.
void requireAccount();

/**
 * The map workspace owns the page; the offline library and its tour view live
 * under hash routes (`#/`, `#/tour/<id>`, `#/diagnose`).
 */
function Root() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  if (hash.startsWith('#plan')) return <PlanningPanel />;
  if (hash === '#voice') return <VoicePlanner />;
  if (hash.startsWith('#regional')) return <RegionalPage />;
  if (hash === '#/unterwegs') return <Companion />;
  return hash.startsWith('#/') ? <OfflineApp /> : <App />;
}

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
