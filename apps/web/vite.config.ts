import react from '@vitejs/plugin-react';
import { themeCss } from '@wander/theme';
import { createReadStream, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { defineConfig, mergeConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';

import { SECURITY_HEADERS } from '../api/src/security-headers.ts';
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

/**
 * Model weights never go into git. With WANDER_MODELS_DIR set, dev and preview
 * serve that folder under /models/ (companion GGUF, offline voice models).
 */
function localModels(): Plugin {
  const dir = process.env.WANDER_MODELS_DIR;
  const serve = (server: ViteDevServer | PreviewServer) => {
    if (!dir) return;
    const root = resolve(dir);
    server.middlewares.use('/models', (req, res, next) => {
      const file = resolve(root, `.${decodeURIComponent((req.url ?? '/').split('?')[0]!)}`);
      if (!file.startsWith(root + sep)) return next();
      try {
        const { size } = statSync(file);
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': size });
        createReadStream(file).pipe(res);
      } catch {
        next();
      }
    });
  };
  return { name: 'wander-models', configureServer: serve, configurePreviewServer: serve };
}

/**
 * The jury-facing model page is its own entry (model.html), so the app's start
 * bundle does not grow. Dev and preview answer `/benchmark` and `/model` with it, as the host does;
 * the partner page (partners.html) works the same way under `/partners`.
 */
function modelPage(): Plugin {
  const rewrite = (server: ViteDevServer | PreviewServer): void => {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/(benchmark|model)\/?(\?|$)/.test(req.url)) req.url = req.url.replace(/^\/(benchmark|model)\/?/, '/model.html');
      else if (req.url && /^\/partners\/?(\?|$)/.test(req.url)) req.url = req.url.replace(/^\/partners\/?/, '/partners.html');
      next();
    });
  };
  return { name: 'wander-model-page', configureServer: rewrite, configurePreviewServer: rewrite };
}

/** apps/api; without keys it answers from the recorded Zermatt → Schwarzsee responses. */
const API = process.env.WANDER_API_URL ?? 'http://127.0.0.1:8787';

export default mergeConfig(
  defineConfig({
    plugins: [react(), wanderTheme(), localModels(), modelPage()],
    // voice-input: /api goes to apps/api so provider keys stay server-side.
    // user-accounts: the API accepts `/api/<route>` itself, so dev, preview and hosted use the same paths and one cookie origin.
    server: { port: 5173, strictPort: false, proxy: { '/api': API, '/forecast': API } },
    // The built app runs under the hosted headers (CSP included), so preview and e2e catch a blocked host.
    preview: { port: 4173, strictPort: true, headers: { ...SECURITY_HEADERS }, proxy: { '/api': API, '/forecast': API } },
    build: {
      target: 'es2023',
      chunkSizeWarningLimit: 1300,
      // Screens load their own chunks. The two large libraries get chunks of their own,
      // so an app update does not make phones download them again.
      rolldownOptions: {
        input: { index: resolve(import.meta.dirname, 'index.html'), model: resolve(import.meta.dirname, 'model.html'), partners: resolve(import.meta.dirname, 'partners.html') },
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
