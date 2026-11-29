import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { exampleTour } from '@wander/contracts/fixtures';
import { loadAccount } from './account.ts';
// offline-tours: registers the service worker and names downloads the last session left unfinished.
import { openTour, startOffline } from './offline/client.ts';
import { useOfflineValue, useOnline } from './offline/ui/useOffline.ts';
import { RouteBoundary } from './shell/RouteBoundary.tsx';
import { Shell, type AccountPage, type Section } from './shell/Shell.tsx';
import { latestPlannedTour } from './tour/planned.ts';
import { NotificationProvider } from './ui/Notifications.tsx';
import { startStandalone } from './shell/standalone.ts';
import { watchSession } from './ui/session.ts';

// Each screen is its own chunk, so the map library loads only with a screen that shows a map.
const App = lazy(() => import('./App.tsx').then((module) => ({ default: module.App })));
// field-companion: companion screen under #/unterwegs, loaded when it is opened (model glue, voice, Kesch data).
const Companion = lazy(() => import('./companion/ui/Companion.tsx').then((module) => ({ default: module.Companion })));
const OfflineApp = lazy(() => import('./offline/ui/OfflineApp.tsx').then((module) => ({ default: module.OfflineApp })));
// route-planning: the planner lives under #plan (voice input included).
const PlanningPanel = lazy(() => import('./planning/PlanningPanel.tsx').then((module) => ({ default: module.PlanningPanel })));
// trip-supplies: profile, "Mein Gear" and the TripSupplies Probelauf under #profil.
const ProfilePage = lazy(() => import('./supplies/ProfilePage.tsx').then((module) => ({ default: module.ProfilePage })));
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

// Home Screen app: external links open in Safari, an offline start opens the saved tours.
startStandalone();
void startOffline();
// user-accounts: an ended sign-in shows a prompt to sign in again instead of raw errors.
watchSession();
// user-accounts: online without a session → sign-in page; offline the app opens as before.
void loadAccount();

/** The tour `#karte` shows without an id: the last planned tour, else the shared example. */
function defaultMapTourId(): string | undefined {
  const example = new URLSearchParams(location.search).get('example');
  if (example === null) return latestPlannedTour()?.id ?? exampleTour.id;
  return example === 'shared' ? exampleTour.id : undefined;
}

function MapEntry({ tourId }: { tourId: string | undefined }) {
  const online = useOnline();
  // Offline, the live basemap cannot load: open the downloaded copy of the shown tour instead.
  const shownId = tourId ?? defaultMapTourId();
  const pack = useOfflineValue(() => !online && shownId ? openTour(shownId) : Promise.resolve(undefined), [online, shownId]);
  if (!online && shownId && pack.loading) return <p role="status">Opening offline map …</p>;
  if (!online && shownId && pack.value?.entry.active) return <OfflineApp mapTourId={shownId} />;
  return <App tourId={tourId} />;
}

/**
 * Hash routes: `#plan` planner, `#karte[/<id>]` map with a planned tour (else
 * the last one, else the example), `#/…` offline library and saved tours,
 * `#/unterwegs` companion and `#profil` profile and gear.
 */
function route(hash: string): { section: Section | AccountPage; page: React.ReactNode } {
  if (hash.startsWith('#profil')) return { section: 'profile', page: <ProfilePage /> };
  const query = new URLSearchParams(location.search);
  if (hash.startsWith('#plan') || hash === '#voice' || hash.startsWith('#regional') ||
      (!hash && !query.has('forecast') && !query.has('example'))) return { section: 'plan', page: <PlanningPanel /> };
  const field = /^#\/unterwegs(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,63}))?$/.exec(hash);
  if (field) return { section: 'companion', page: <Suspense fallback={<p role="status">Opening On the trail …</p>}><Companion tourId={field[1]} /></Suspense> };
  const offlineMap = /^#karte\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/offline$/.exec(hash);
  if (offlineMap) return { section: 'map', page: <OfflineApp mapTourId={offlineMap[1]!} /> };
  if (hash.startsWith('#/')) return { section: 'library', page: <OfflineApp /> };
  const id = hash.startsWith('#karte/') ? decodeURIComponent(hash.slice('#karte/'.length)) : undefined;
  return { section: 'map', page: <MapEntry key={id ?? 'latest'} tourId={id} /> };
}

function Root() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const { section, page } = route(hash);
  return (
    <Shell active={section} routeKey={hash}>
      <RouteBoundary resetKey={hash}>
        <Suspense fallback={<div className="route-loading" aria-busy="true" />}>{page}</Suspense>
      </RouteBoundary>
    </Shell>
  );
}

createRoot(root).render(
  <StrictMode>
    <NotificationProvider><Root /></NotificationProvider>
  </StrictMode>,
);
