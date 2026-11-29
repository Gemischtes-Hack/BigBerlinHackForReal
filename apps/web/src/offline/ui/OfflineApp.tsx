import { useEffect, useState } from 'react';
import { PoweredBy } from '../../partners/PoweredBy.tsx';

import { Diagnostics } from './Diagnostics.tsx';
import { Library } from './Library.tsx';
import { TourScreen } from './TourScreen.tsx';
import './offline.css';
import { useOnline } from './useOffline.ts';

function useHashRoute(): string {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

/**
 * Saved-tour library, tour view and diagnostics behind hash routes
 * (`#/`, `#/tour/<id>`, `#/diagnose`). Self-contained: its styles are scoped
 * to `.offline-app` and it brings its own header.
 */
export function OfflineApp({ mapTourId }: { mapTourId?: string } = {}) {
  const route = useHashRoute();
  const online = useOnline();
  const tour = /^\/tour\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(route);

  if (mapTourId) return <div className="offline-app"><TourScreen key={mapTourId} tourId={mapTourId} fromMap /></div>;

  return (
    <div className="offline-app">
      <div className="bar" role="region" aria-label="Meine Touren">
        <h1>
          <a href="#/">Meine Touren</a>
        </h1>
        <span className={`tag ${online ? '' : 'tag--caution'}`} data-testid="network" role="status">
          {online ? 'Online' : 'Offline'}
        </span>
        <a className="bar__link" href="#/diagnose">
          Diagnose
        </a>
      </div>
      {tour ? <TourScreen key={tour[1]} tourId={tour[1]!} /> : route === '/diagnose' ? <Diagnostics /> : <Library />}
      {!tour && <footer className="page"><PoweredBy /></footer>}
    </div>
  );
}
