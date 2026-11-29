import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PartnersPage } from './PartnersPage.tsx';
import './partners-page.css';

// The jury-facing partner page (/partners): its own entry like /benchmark, no sign-in,
// no service worker, so the app's start bundle stays as it is.
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <PartnersPage />
  </StrictMode>,
);
