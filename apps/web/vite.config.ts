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

/** apps/api; without keys it answers from the recorded Zermatt → Schwarzsee responses. */
const API = process.env.WANDER_API_URL ?? 'http://127.0.0.1:8787';

export default mergeConfig(
  defineConfig({
    plugins: [react(), wanderTheme()],
    // voice-input: /api goes to apps/api so provider keys stay server-side.
    // user-accounts: the API accepts `/api/<route>` itself, so dev, preview and hosted use the same paths and one cookie origin.
    server: { port: 5173, strictPort: false, proxy: { '/api': API, '/forecast': API } },
    preview: { port: 4173, strictPort: true, proxy: { '/api': API, '/forecast': API } },
    build: {
      target: 'es2023',
      chunkSizeWarningLimit: 1300,
      // Screens load their own chunks. The two large libraries get chunks of their own,
      // so an app update does not make phones download them again.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'maplibre', test: /node_modules[\\/]maplibre-gl[\\/]/ },
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            ],
          },
        },
      },
    },
  }),
  offlineShell,
);
