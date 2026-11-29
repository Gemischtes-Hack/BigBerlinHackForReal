import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ModelPage } from './ModelPage.tsx';
import './model.css';

// The jury-facing model page (/model): its own entry, no sign-in, no service worker,
// so the app's start bundle stays as it is.
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <ModelPage />
  </StrictMode>,
);
