import { defineConfig, mergeConfig } from 'vite';

import { offlineShell } from './vite.offline.ts';

// Placeholder shell config until the map workspace (lane A) lands its own.
// The only offline-tours addition a shell config needs is the mergeConfig with offlineShell.
export default mergeConfig(
  defineConfig({
    server: { port: 5173, strictPort: false },
    preview: { port: 4173, strictPort: true },
    build: { target: 'es2023', chunkSizeWarningLimit: 1600 },
  }),
  offlineShell,
);
