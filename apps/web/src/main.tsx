import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import * as offline from './offline/client.ts';
import './styles.css';

void offline.startOffline();
// Reachable from the console and from acceptance tests; holds no secrets.
(window as unknown as { wanderOffline: typeof offline }).wanderOffline = offline;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
