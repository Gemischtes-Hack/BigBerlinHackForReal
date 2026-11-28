import { expect, test } from '@playwright/test';
import { colors } from '@wander/theme';
import { countMapPixels, expectRouteVisible, isCompact, openExample, settle } from './support.ts';

/**
 * map-basemaps: the basemap switcher and the free 3D camera. Tiles are blocked
 * offline, so these checks cover the controls, the route on top of every
 * basemap and the camera, not the look of the third-party tiles.
 */
test.describe('Requirement: Basemaps for planning', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === 'phone-no-webgl', 'The plain map has no layers');
  });

  test('opens on Topo and offers Swisstopo, Luftbild and Einfach with the route on top of each', async ({ page }, testInfo) => {
    await openExample(page);
    const theme = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
    const map = page.locator('.map');
    await expect(map).toHaveAttribute('data-basemap', 'topo');

    for (const [label, value] of [
      ['Swisstopo', 'swisstopo'],
      ['Luftbild', 'aerial'],
      ['Einfach', 'simple'],
      ['Topo', 'topo'],
    ] as const) {
      if (isCompact(page)) await page.getByRole('button', { name: 'Darstellung' }).click();
      const option = page.getByRole('radio', { name: label, exact: true });
      await expect(option).toHaveAttribute('title', /.+/);
      await option.click();
      await page.keyboard.press('Escape');
      await expect(map).toHaveAttribute('data-basemap', value);
      await settle(page);
      await expectRouteVisible(page);
      expect(await countMapPixels(page, colors[theme].route), `route pixels on ${label}`).toBeGreaterThan(300);
    }

    // The example lies in Switzerland, so swisstopo needs no coverage notice.
    await expect(page.getByTestId('basemap-notice')).toHaveCount(0);

    // The choice is kept for the next visit.
    if (isCompact(page)) await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('radio', { name: 'Swisstopo', exact: true }).click();
    await page.reload();
    await expect(map).toHaveAttribute('data-basemap', 'swisstopo');
  });

  test('3D frees the camera: compass, turn-and-tilt hint and ⌘+drag; 2D returns flat and north-up', async ({ page }) => {
    test.skip(isCompact(page), 'Mouse gestures are checked on the desktop layout');
    await openExample(page);
    const compass = page.locator('.maplibregl-ctrl-compass');
    await expect(compass).toBeHidden();

    await page.getByTestId('terrain-3d').click();
    await expect(page.locator('.map-canvas')).toHaveAttribute('data-camera', '3d');
    await expect(compass).toBeVisible();
    const hint = page.getByTestId('camera-hint');
    await expect(hint).toContainText(/(⌘|Strg) \+ Ziehen/);

    const icon = compass.locator('.maplibregl-ctrl-icon');
    const before = await icon.evaluate((el) => (el as HTMLElement).style.transform);
    const canvas = await page.locator('.map-canvas canvas').boundingBox();
    const x = canvas!.x + canvas!.width * 0.6;
    const y = canvas!.y + canvas!.height * 0.45;
    await page.keyboard.down('Meta');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 160, y + 20, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.up('Meta');

    // The compass turned with the view, and the hint has done its job.
    await expect.poll(() => icon.evaluate((el) => (el as HTMLElement).style.transform)).not.toBe(before);
    await expect(hint).toHaveCount(0);

    await page.getByTestId('terrain-3d').click();
    await expect(page.locator('.map-canvas')).toHaveAttribute('data-camera', '2d');
    await expect(compass).toBeHidden();
    await settle(page);
    await expectRouteVisible(page);
  });
});
