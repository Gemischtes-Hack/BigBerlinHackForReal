import { defineConfig } from 'vite';

export default defineConfig({
  define: {
    // Shown on the diagnostics screen so an acceptance record names the build it ran.
    __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16) + 'Z'),
  },
  build: {
    target: 'safari16',
    sourcemap: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    // An iPhone needs HTTPS to register the service worker; docs/offline-acceptance.md reaches this preview through a tunnel.
    allowedHosts: ['.trycloudflare.com'],
  },
});
