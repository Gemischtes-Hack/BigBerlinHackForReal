import { defineConfig, devices } from '@playwright/test';

/**
 * Separate from playwright.config.ts of the map workspace: these specs start
 * their own host so they can stop it, and relaunch a persistent browser profile.
 *
 * Acceptance scenarios of openspec/changes/offline-tours against the production
 * build, in desktop browser engines with a phone-sized viewport. This simulates
 * the device; it does not replace the run on an actual iPhone in airplane mode
 * (docs/offline-acceptance.md).
 */
export default defineConfig({
  testDir: 'e2e-offline',
  outputDir: 'test-results/offline',
  timeout: 90_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Pixel 7'] } },
    { name: 'webkit', use: { ...devices['iPhone 15'] } },
  ],
});
