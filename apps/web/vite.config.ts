import react from '@vitejs/plugin-react';
import { themeCss } from '@wander/theme';
import { defineConfig, type Plugin } from 'vite';

/**
 * Writes the shared theme tokens into the page head, so the semantic colours
 * exist before any script runs and stay defined in one place.
 */
function wanderTheme(): Plugin {
  return {
    name: 'wander-theme',
    transformIndexHtml: (html) => html.replace('<!--wander-theme-->', `<style id="wander-theme">\n${themeCss()}\n</style>`),
  };
}

/** apps/api; without keys it answers from the recorded Zermatt → Schwarzsee responses. */
const API = process.env.WANDER_API_URL ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react(), wanderTheme()],
  server: { port: 5173, strictPort: false, proxy: { '/forecast': API } },
  preview: { port: 4173, strictPort: true, proxy: { '/forecast': API } },
  build: { target: 'es2023', chunkSizeWarningLimit: 1300 },
});
