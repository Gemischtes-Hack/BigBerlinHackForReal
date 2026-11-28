import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Acceptance checks for map-workspace against the production build.
 *
 * Tile, font and elevation hosts are blocked by default (see e2e/support.ts),
 * so the suite runs without a network and proves the route does not depend on
 * a basemap. `WANDER_E2E_ONLINE=1` lets the real tiles through for the checks
 * over terrain and imagery.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // A device zone and language far from the route: clock text must still be Swiss time in German.
    timezoneId: 'America/Los_Angeles',
    locale: 'en-US',
  },
  webServer: {
    command: 'npm run build && npm run preview',
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'desktop-light',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, colorScheme: 'light' },
    },
    {
      name: 'phone-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
        colorScheme: 'dark',
      },
    },
    {
      // Chromium with WebGL switched off entirely: the plain map has to carry everything.
      name: 'phone-no-webgl',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
        colorScheme: 'light',
        launchOptions: { args: ['--disable-3d-apis'] },
      },
    },
  ],
});
