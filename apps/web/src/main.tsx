import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
// offline-tours: registers the service worker and names downloads the last session left unfinished.
import { startOffline } from './offline/index.ts';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

void startOffline();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
