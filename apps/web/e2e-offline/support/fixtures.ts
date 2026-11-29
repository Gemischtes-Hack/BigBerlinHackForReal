import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { test as base, expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';

import { TestServer } from './server.ts';

const APP_DIR = resolve(import.meta.dirname, '../..');
/** Tour id of the shared example in @wander/contracts. */
export const EXAMPLE = 'example-zermatt-schwarzsee';

export interface PackSet {
  /** Directory named `packs`, served at /packs. */
  dir: string;
  /** Pack version by tour id, as shown in `data-version`. */
  versions: Record<string, string>;
}

export interface Phone {
  server: TestServer;
  /** Builds a set of example packs. `refresh` yields pack version 2 of the same tours, with every source answering. */
  buildPacks(options?: { tours?: string[]; refresh?: boolean }): PackSet;
  /** Launches the app on the same device storage. `airplane` cuts the network at the browser as well. */
  launch(options?: { airplane?: boolean; initScript?: string }): Promise<Page>;
  /** Closes the app the way swiping it away does: nothing in memory survives, storage does. */
  kill(): Promise<void>;
  context(): BrowserContext;
}

export const test = base.extend<{ phone: Phone }>({
  phone: async ({ browserName, playwright, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }, use, testInfo) => {
    const work = mkdtempSync(join(tmpdir(), 'wander-e2e-'));
    const profile = join(work, 'profile');
    let sets = 0;

    const buildPacks: Phone['buildPacks'] = (options = {}) => {
      const dir = join(work, `set-${(sets += 1)}`, 'packs');
      const tours = (options.tours ?? [EXAMPLE]).map((id) => `${id}=Zermatt → Schwarzsee${id === EXAMPLE ? '' : ` (${id})`}`);
      const out = execFileSync(
        process.execPath,
        ['scripts/build-packs.ts', '--out', dir, '--tours', tours.join(','), ...(options.refresh ? ['--refresh'] : [])],
        { cwd: APP_DIR, encoding: 'utf8' },
      );
      const versions = Object.fromEntries([...out.matchAll(/^(\S+) v(\d+):/gm)].map((match) => [match[1]!, match[2]!]));
      return { dir, versions };
    };

    const server = new TestServer(join(APP_DIR, 'dist'), buildPacks().dir);
    await server.start();

    let context: BrowserContext | undefined;
    const phone: Phone = {
      server,
      buildPacks,
      context: () => context!,
      async launch(options = {}) {
        context = await playwright[browserName].launchPersistentContext(profile, {
          viewport,
          hasTouch,
          locale: 'de-DE',
          offline: options.airplane ?? false,
          ...(userAgent === undefined ? {} : { userAgent }),
          ...(deviceScaleFactor === undefined ? {} : { deviceScaleFactor }),
          // Only Chromium and WebKit emulate a mobile viewport.
          ...(browserName === 'firefox' ? {} : { isMobile }),
        });
        if (options.initScript) await context.addInitScript(options.initScript);
        const page = context.pages()[0] ?? (await context.newPage());
        page.on('pageerror', (error) => testInfo.annotations.push({ type: 'pageerror', description: error.message }));
        // The library lives under the hash routes; `/` is the map workspace.
        await page.goto(`${server.url}/#/`);
        return page;
      },
      async kill() {
        await context?.close();
        context = undefined;
      },
    };

    await use(phone);
    await context?.close();
    await server.stop();
    rmSync(work, { recursive: true, force: true });
  },
});

export { expect };

/** Waits until the service worker controls the page, i.e. a relaunch no longer needs the host. */
export async function shellReady(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, undefined, { timeout: 20_000 });
}

export async function openExamples(page: Page): Promise<void> {
  const examples = page.locator('.example-tours');
  if (await examples.getAttribute('open') === null) await examples.locator('summary').click();
}

export async function saveExample(page: Page, tourId = EXAMPLE): Promise<void> {
  await shellReady(page);
  await openExamples(page);
  await page.getByTestId(`catalog-${tourId}`).getByTestId('save').click();
  await expect(page.getByTestId(`saved-${tourId}`)).toContainText('Heruntergeladen', { timeout: 30_000 });
}

/** Opens a saved tour and waits for the map to finish drawing from device storage. */
export async function openSaved(page: Page, tourId = EXAMPLE): Promise<void> {
  await page.getByTestId(`saved-${tourId}`).getByTestId('open').click();
  await expect(page.getByTestId('tour')).toBeVisible();
  await expect(page.getByTestId('map')).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
  await expect(page.getByTestId('map')).toHaveAttribute('data-failed-tiles', '0');
}
