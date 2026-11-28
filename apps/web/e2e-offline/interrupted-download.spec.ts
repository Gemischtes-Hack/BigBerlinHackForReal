/**
 * Requirement: Interrupted download.
 * WHEN a download fails or storage is exhausted
 * THEN the old version opens and the incomplete transfer is identified.
 */
import type { Page } from '@playwright/test';

import { EXAMPLE, expect, openExamples, openSaved, saveExample, test } from './support/fixtures.ts';
import type { Phone } from './support/fixtures.ts';
import type { Fault } from './support/server.ts';

/** Saves the first data version, then publishes a later one on the host. */
async function saveThenPublishUpdate(phone: Phone): Promise<{ page: Page; oldVersion: string; newVersion: string }> {
  const page = await phone.launch();
  await saveExample(page);
  const oldVersion = (await page.getByTestId(`saved-${EXAMPLE}`).getAttribute('data-version'))!;
  const update = phone.buildPacks({ refresh: true });
  phone.server.usePacks(update.dir);
  await page.reload();
  await expect(page.getByTestId(`saved-${EXAMPLE}`).getByTestId('refresh')).toBeVisible();
  expect(update.versions[EXAMPLE]).not.toBe(oldVersion);
  return { page, oldVersion, newVersion: update.versions[EXAMPLE]! };
}

/** The old version is still the one that opens, complete, and the failed update is named on both screens. */
async function expectOldVersionAndNamedTransfer(page: Page, oldVersion: string, reason: string, text: RegExp): Promise<void> {
  const card = page.getByTestId(`saved-${EXAMPLE}`);
  const notice = card.getByTestId('transfer-incomplete');
  await expect(notice).toHaveAttribute('data-reason', reason, { timeout: 45_000 });
  await expect(notice).toContainText('Aktualisierung unvollständig');
  await expect(notice).toContainText(text);
  await expect(notice).toContainText('Geöffnet wird weiterhin die vollständige Version');
  await expect(card).toHaveAttribute('data-version', oldVersion);
  await expect(card).toHaveAttribute('data-health', 'complete');

  await openSaved(page);
  await expect(page.getByTestId('tour')).toHaveAttribute('data-version', oldVersion);
  await expect(page.getByTestId('tour-transfer-incomplete')).toContainText(text);
  // Data of the old version: weather on stage 3 is still missing and the bulletin is the earlier one.
  await expect(page.getByTestId('tour')).toHaveAttribute('data-evidence', 'partial');
  await expect(page.getByTestId('weather-stage-3')).toContainText('nicht geprüft');
  await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 2');
}

const failures: Array<{ name: string; fault: Fault; breaks: (path: string) => boolean; reason: string; text: RegExp }> = [
  {
    name: 'the connection drops in the middle of a file',
    fault: 'drop',
    breaks: (path) => path.endsWith('/tour.json'),
    reason: 'network',
    text: /Verbindung unterbrochen/,
  },
  {
    name: 'the provider answers 503 for the manifest',
    fault: 503,
    breaks: (path) => path.endsWith('/manifest.json'),
    reason: 'network',
    text: /Server nicht erreichbar/,
  },
  {
    name: 'a file arrives with wrong bytes',
    fault: 'corrupt',
    breaks: (path) => path.endsWith('/tour.json'),
    reason: 'integrity',
    text: /Prüfsumme stimmt nicht/,
  },
];

for (const failure of failures) {
  test(`update fails because ${failure.name}: old version opens, transfer is named, retry completes`, async ({ phone }) => {
    let { page, oldVersion, newVersion } = await saveThenPublishUpdate(phone);
    phone.server.fault = (path) => (failure.breaks(path) ? failure.fault : undefined);
    await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('refresh').click();
    await expectOldVersionAndNamedTransfer(page, oldVersion, failure.reason, failure.text);

    // The record of the failed update survives closing the app, and the old version opens with no host.
    await phone.kill();
    await phone.server.stop();
    page = await phone.launch({ airplane: true });
    await expectOldVersionAndNamedTransfer(page, oldVersion, failure.reason, failure.text);

    // Back in reception with a healthy host, the retry completes and the new version takes over.
    await phone.kill();
    phone.server.fault = () => undefined;
    await phone.server.start();
    page = await phone.launch();
    await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('retry').click();
    await expect(page.getByTestId(`saved-${EXAMPLE}`)).toHaveAttribute('data-version', newVersion, { timeout: 30_000 });
    await expect(page.getByTestId('transfer-incomplete')).toHaveCount(0);
    await openSaved(page);
    await expect(page.getByTestId('tour')).toHaveAttribute('data-evidence', 'complete');
    await expect(page.getByTestId('weather-stage-3')).toContainText('°C');
    await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 1');
  });
}

test('the app is closed while an update downloads: on relaunch the old version opens and the transfer is named', async ({ phone }) => {
  let { page, oldVersion } = await saveThenPublishUpdate(phone);
  phone.server.fault = (path) => (path.endsWith('/tour.json') ? 'stall' : undefined);
  await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('refresh').click();
  await expect(page.getByTestId('transfer-running')).toBeVisible();

  await phone.kill();
  await phone.server.stop();
  page = await phone.launch({ airplane: true });
  await expectOldVersionAndNamedTransfer(page, oldVersion, 'interrupted', /durch Schließen der App unterbrochen/);
});

test('a first download that fails leaves nothing half-open and can be discarded', async ({ phone }) => {
  const page = await phone.launch();
  phone.server.fault = (path) => (/\/tiles\/map\/14\//.test(path) ? 'drop' : undefined);
  await openExamples(page);
  await page.getByTestId(`catalog-${EXAMPLE}`).getByTestId('save').click();

  const card = page.getByTestId(`saved-${EXAMPLE}`);
  await expect(card.getByTestId('transfer-incomplete')).toContainText('Download unvollständig');
  await expect(card.getByTestId('transfer-incomplete')).toContainText('noch nicht offline verfügbar');
  await expect(card.getByTestId('open')).toHaveCount(0);
  await page.goto(`${phone.server.url}/#/tour/${EXAMPLE}`);
  await expect(page.getByTestId('tour-missing')).toBeVisible();

  await page.goto(`${phone.server.url}/#/`);
  await card.getByTestId('discard').click();
  await expect(page.getByTestId('library-empty')).toBeVisible();
  expect(await page.evaluate(async () => (await (await caches.open('wander-pack-assets-v1')).keys()).length)).toBe(0);
});

test('too little reported space is found before the download starts', async ({ phone }) => {
  let { page, oldVersion } = await saveThenPublishUpdate(phone);
  await phone.kill();
  // The device reports 100 bytes free. Browser engines on a desktop cannot be filled for real, so the figure is injected.
  page = await phone.launch({
    initScript: `Object.defineProperty(Object.getPrototypeOf(navigator.storage), 'estimate', {
      configurable: true,
      value: async () => ({ quota: 6000000, usage: 5999900 }),
    });`,
  });
  const before = phone.server.requests.length;
  await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('refresh').click();
  await expect(page.getByTestId('transfer-incomplete')).toContainText('frei laut Gerät: 100 B');
  // Only the manifest was requested; no asset download was attempted.
  expect(phone.server.requests.slice(before).filter((path) => /\/packs\/.+\/.+\/(?!manifest\.json)/.test(path))).toEqual([]);
  await expectOldVersionAndNamedTransfer(page, oldVersion, 'quota', /Zu wenig Speicherplatz/);
});

test.describe('storage exhausted while writing', () => {
  // The browser refuses real writes only under a quota forced through the Chromium DevTools protocol.
  // On iPhone this case is exercised by hand (docs/offline-acceptance.md).
  test.skip(({ browserName }) => browserName !== 'chromium', 'a write quota can only be forced in Chromium');

  test('the write of a downloaded file is refused', async ({ phone }) => {
    const { page, oldVersion } = await saveThenPublishUpdate(phone);
    const session = await phone.context().newCDPSession(page);
    const { usage } = await session.send('Storage.getUsageAndQuota', { origin: phone.server.url });
    await session.send('Storage.overrideQuotaForOrigin', { origin: phone.server.url, quotaSize: Math.ceil(usage) + 100 });
    await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('refresh').click();
    await expectOldVersionAndNamedTransfer(page, oldVersion, 'quota', /Zu wenig Speicherplatz/);

    // With the limit lifted, the retry completes.
    await session.send('Storage.overrideQuotaForOrigin', { origin: phone.server.url });
    await page.goto(`${phone.server.url}/#/`);
    await page.getByTestId(`saved-${EXAMPLE}`).getByTestId('retry').click();
    await expect(page.getByTestId('transfer-incomplete')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId(`saved-${EXAMPLE}`)).not.toHaveAttribute('data-version', oldVersion);
  });
});
