/** Local library: six prepared tours, user-saved tours, verification, repair and deletion. */
import { EXAMPLE, expect, openExamples, openSaved, saveExample, shellReady, test } from './support/fixtures.ts';

const SIX = ['tour-1', 'tour-2', 'tour-3', 'tour-4', 'tour-5', 'tour-6'];
const assetCount = 'async () => (await (await caches.open("wander-pack-assets-v1")).keys()).length';

test('six prepared tours and a user-saved tour cold-open without a host', async ({ phone }) => {
  const packs = phone.buildPacks({ tours: [...SIX, 'my-tour'] });
  phone.server.usePacks(packs.dir);
  let page = await phone.launch();
  await shellReady(page);
  await openExamples(page);
  for (const id of SIX) {
    await page.getByTestId(`catalog-${id}`).getByTestId('save').click();
    await expect(page.getByTestId(`saved-${id}`)).toContainText('Heruntergeladen', { timeout: 30_000 });
  }
  // A tour the user saved from planning arrives through the same call with origin "saved".
  await page.evaluate(
    ({ url }) => (window as unknown as { wanderOffline: { saveTour(request: object): Promise<unknown> } }).wanderOffline.saveTour({ tourId: 'my-tour', title: 'Meine Tour', manifestUrl: url, origin: 'saved' }),
    { url: `/packs/my-tour/${packs.versions['my-tour']}/manifest.json` },
  );
  await expect(page.getByTestId('saved-my-tour')).toContainText('Selbst gespeichert');
  // The seven tours share their map tiles; identical bytes are stored once.
  expect(await page.evaluate(`(${assetCount})()`)).toBeLessThan(113 + 7 * 3);

  await phone.kill();
  await phone.server.stop();
  page = await phone.launch({ airplane: true });
  await expect(page.getByTestId('library').locator('> li')).toHaveCount(7);
  for (const id of [...SIX, 'my-tour']) {
    await page.goto(`${phone.server.url}/#/`);
    await expect(page.getByTestId(`saved-${id}`)).toHaveAttribute('data-health', 'complete');
    await openSaved(page, id);
    await expect(page.getByTestId('profile-readout')).toContainText('Zermatt → Furi');
    await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 2');
  }
});

test('verification finds missing files, saving again repairs them, deletion empties the device', async ({ phone }) => {
  const page = await phone.launch();
  await saveExample(page);
  const card = page.getByTestId(`saved-${EXAMPLE}`);

  await card.getByTestId('verify').click();
  await expect(card.getByTestId('verify-report')).toContainText('Prüfsummen stimmen');

  // The system evicts part of the stored bytes behind the app's back.
  await page.evaluate(async () => {
    const cache = await caches.open('wander-pack-assets-v1');
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, 5).map((key) => cache.delete(key)));
  });
  await page.reload();
  await expect(card).toHaveAttribute('data-health', 'damaged');
  await expect(card.getByTestId('damaged')).toContainText('5 Dateien dieser Tour fehlen');
  await expect(card.getByTestId('verify')).toBeVisible();

  const before = phone.server.requests.length;
  await card.getByTestId('refresh').click();
  await expect(card).toHaveAttribute('data-health', 'complete', { timeout: 30_000 });
  // Only the manifest and the five missing files were fetched again.
  expect(phone.server.requests.slice(before).filter((path) => path.startsWith('/packs/') && !path.endsWith('catalog.json')).length).toBe(6);

  await card.getByTestId('delete').click();
  await card.getByTestId('delete-confirm').click();
  await expect(page.getByTestId('library-empty')).toBeVisible();
  expect(await page.evaluate(`(${assetCount})()`)).toBe(0);
  await page.goto(`${phone.server.url}/#/tour/${EXAMPLE}`);
  await expect(page.getByTestId('tour-missing')).toBeVisible();
  // The tour is offered again for saving.
  await page.goto(`${phone.server.url}/#/`);
  await openExamples(page);
  await expect(page.getByTestId(`catalog-${EXAMPLE}`).getByTestId('save')).toBeVisible();
});

test('"Alle Offline-Daten löschen" removes every tour and every stored byte', async ({ phone }) => {
  const packs = phone.buildPacks({ tours: ['tour-1', 'tour-2'] });
  phone.server.usePacks(packs.dir);
  const page = await phone.launch();
  await saveExample(page, 'tour-1');
  await saveExample(page, 'tour-2');
  await page.getByTestId('delete-all').click();
  await page.getByTestId('delete-all-confirm').click();
  await expect(page.getByTestId('library-empty')).toBeVisible();
  expect(await page.evaluate(`(${assetCount})()`)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { wanderOffline: { loadLibrary(): Promise<unknown[]> } }).wanderOffline.loadLibrary())).toEqual([]);
});
