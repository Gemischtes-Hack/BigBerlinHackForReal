import { useEffect, useState } from 'react';

import { Diagnostics } from './ui/Diagnostics.tsx';
import { Library } from './ui/Library.tsx';
import { TourScreen } from './ui/TourScreen.tsx';
import { useOnline } from './ui/useOffline.ts';

function useHashRoute(): string {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

export function App() {
  const route = useHashRoute();
  const online = useOnline();
  const tour = /^\/tour\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(route);

  return (
    <>
      <header className="bar">
        <h1>
          <a href="#/">Wander</a>
        </h1>
        <span className={`tag ${online ? '' : 'tag--caution'}`} data-testid="network" role="status">
          {online ? 'Online' : 'Offline'}
        </span>
        <a className="bar__link" href="#/diagnose">
          Diagnose
        </a>
      </header>
      {tour ? <TourScreen key={tour[1]} tourId={tour[1]!} /> : route === '/diagnose' ? <Diagnostics /> : <Library />}
    </>
  );
}
