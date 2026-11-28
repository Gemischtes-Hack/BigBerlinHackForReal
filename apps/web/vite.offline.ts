/**
 * What the offline shell needs from the app's Vite config. vite.config.ts
 * merges this in, so the shell file itself stays with the map workspace lane.
 */
import type { UserConfig } from 'vite';

export const offlineShell: UserConfig = {
  define: {
    // Shown on the diagnostics screen so an acceptance record names the build it ran.
    __BUILD_ID__: JSON.stringify(`${new Date().toISOString().slice(0, 16)}Z`),
  },
  preview: {
    // An iPhone needs HTTPS to register the service worker; docs/offline-acceptance.md reaches the preview through a tunnel.
    allowedHosts: ['.trycloudflare.com'],
  },
};
