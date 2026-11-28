import { defineConfig, devices } from '@playwright/test';

/**
 * Acceptance scenarios of openspec/changes/offline-tours against the production
 * build, in desktop browser engines with a phone-sized viewport. This simulates
 * the device; it does not replace the run on an actual iPhone in airplane mode
 * (docs/offline-acceptance.md).
 */
export default defineConfig({
  testDir: 'e2e',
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
