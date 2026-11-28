import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
// offline-tours: registers the service worker and names downloads the last session left unfinished.
import { OfflineApp, startOffline } from './offline/index.ts';
import './styles.css';
// voice-input: standalone voice planning page under `#voice`.
import { VoicePlanner } from './voice/VoicePlanner.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

void startOffline();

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
  if (hash === '#voice') return <VoicePlanner />;
  return hash.startsWith('#/') ? <OfflineApp /> : <App />;
}

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
