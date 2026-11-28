import react from '@vitejs/plugin-react';
import { themeCss } from '@wander/theme';
import { defineConfig, mergeConfig, type Plugin } from 'vite';

import { offlineShell } from './vite.offline.ts';

/**
 * Writes the shared theme tokens into the page head, so the semantic colours
 * exist before any script runs and stay defined in one place.
 */
function wanderTheme(): Plugin {
  return {
    name: 'wander-theme',
    transformIndexHtml: (html) =>
      html.replace('<!--wander-theme-->', `<style id="wander-theme">\n${themeCss()}\n</style>`),
  };
}

export default mergeConfig(
  defineConfig({
    plugins: [react(), wanderTheme()],
    server: { port: 5173, strictPort: false },
    preview: { port: 4173, strictPort: true },
    build: { target: 'es2023', chunkSizeWarningLimit: 1300 },
  }),
  offlineShell,
);
