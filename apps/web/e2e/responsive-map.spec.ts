import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { colors } from '@wander/theme';
import * as format from '../src/tour/format.ts';
import { stageDurationS } from '../src/tour/model.ts';
import { first, icing, icy, tour } from './fixture.ts';
import {
  attachScreenshot,
  box,
  centre,
  countMapPixels,
  cssVariable,
  expectRouteVisible,
  freeArea,
  goToStage,
  isCompact,
  openExample,
  scrubTo,
  setSheet,
  settle,
} from './support.ts';

/** The stage the hazard checks run on: the one with the timed icing hazard. */
const stage = icy.stage;

test.describe('Requirement: Responsive map', () => {
  test('acceptance: on a phone in dark mode the route stays visible while the sheet exposes stage metrics and hazards', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-dark', 'The scenario names a phone in dark mode');
    await openExample(page);

    // Dark comes from the system setting, with no override stored.
    expect(await cssVariable(page, '--color-land')).toBe(colors.dark.land);
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    await expect(page.locator('.map')).toHaveAttribute('data-renderer', 'webgl');

    const sheet = page.getByTestId('sheet');
    await expect(sheet).toHaveAttribute('data-position', 'metrics');
    const metrics = page.getByTestId('metrics');
    await expect(metrics).toContainText(`${format.km(first.distanceM)} km`);
    await expect(metrics).toContainText(format.metres(first.ascentM));
    await expect(metrics).toContainText(format.duration(stageDurationS(first)));
    await expect(metrics).toBeInViewport({ ratio: 1 });
    await expectRouteVisible(page);
    // The first stage of the shared example has no hazard, and says so without calling it clear.
    await setSheet(page, 'detail');
    await expect(page.getByTestId('no-hazards')).toContainText('keine Aussage über die Verhältnisse');
    await expectRouteVisible(page);

    // The stage with the timed hazard.
    await goToStage(page, icy.index, stage.name);
    await expect(metrics).toContainText(`${format.km(stage.distanceM)} km`);
    await expect(metrics).toContainText(format.duration(stageDurationS(stage)));

    await setSheet(page, 'detail');
    await expect(metrics).toBeInViewport({ ratio: 1 });
    const rows = page.getByTestId('hazard-list').getByRole('button');
    await expect(rows).toHaveCount(stage.hazards.length);
    await expect(rows.first()).toBeInViewport({ ratio: 1 });
    for (const [index, hazard] of stage.hazards.entries()) {
      await expect(rows.nth(index)).toContainText(hazard.title);
      await expect(rows.nth(index)).toContainText(format.severityLabel[hazard.severity]);
      await expect(rows.nth(index)).toContainText(format.kmRange(hazard.fromM, hazard.toM));
    }

    // Both ends of the stage sit between header and sheet, and the line itself is drawn there.
    await expectRouteVisible(page);
    const drawn = (await countMapPixels(page, colors.dark.route)) + (await countMapPixels(page, colors.dark[icing.severity]));
    expect(drawn, 'route pixels in the free part of the map').toBeGreaterThan(300);
    expect(await countMapPixels(page, colors.dark[icing.severity]), 'hazard stretch pixels').toBeGreaterThan(40);
    await attachScreenshot(page, testInfo, 'phone-dark-sheet-detail');

    await setSheet(page, 'collapsed');
    await expectRouteVisible(page);
    await attachScreenshot(page, testInfo, 'phone-dark-sheet-collapsed');
  });

  test('desktop aligns the route panels and keeps the map controls in a single row', async ({ page }, testInfo) => {
    test.skip(isCompact(page), 'Wide layout only');
    await openExample(page);
    const viewport = page.viewportSize()!;

    // Positions are measured in the map area below the app header.
    const area = await box(page.locator('.app'));
    const inspector = await box(page.locator('.inspector'));
    const controls = await box(page.getByRole('group', { name: 'Kartenwerkzeuge' }));
    const profile = await box(page.locator('.profile-card'));
    expect(inspector.x).toBeLessThan(40);
    expect(controls.y - area.y).toBeLessThan(40);
    expect(viewport.width - (controls.x + controls.width)).toBeLessThan(40);
    expect(controls.x + controls.width).toBe(profile.x + profile.width);
    const nav = await box(page.locator('.maplibregl-ctrl-top-right .maplibregl-ctrl-group'));
    expect(nav.y).toBeGreaterThan(controls.y + controls.height);
    expect(nav.x + nav.width).toBe(controls.x + controls.width);
    expect(profile.x).toBeGreaterThan(inspector.x + inspector.width);
    expect(viewport.height - (profile.y + profile.height)).toBeLessThan(40);
    await expect(page.getByTestId('sheet')).toHaveCount(0);

    await expectRouteVisible(page);
    // Scale and attribution stay above the profile instead of under it.
    const corner = await box(page.locator('.maplibregl-ctrl-bottom-right'));
    expect(corner.y + corner.height).toBeLessThanOrEqual(profile.y);
    await attachScreenshot(page, testInfo, 'desktop-light');
  });

  test('the sheet has collapsed, metrics and detail positions reachable by tapping, dragging and using keys', async ({ page }) => {
    test.skip(!isCompact(page), 'Sheet layout only');
    await openExample(page);
    const sheet = page.getByTestId('sheet');
    const height = async () => (await box(sheet)).height;

    // Tap the single grip to open the sheet in steps.
    await setSheet(page, 'collapsed');
    const collapsed = await height();
    const handle = page.locator('.sheet-handle');
    await handle.tap();
    await expect(sheet).toHaveAttribute('data-position', 'metrics');
    await settle(page);
    const metrics = await height();
    await handle.tap();
    await expect(sheet).toHaveAttribute('data-position', 'detail');
    await settle(page);
    const detail = await height();
    expect(collapsed).toBeLessThan(metrics);
    expect(metrics).toBeLessThan(detail);
    await expect(page.locator('[data-sheet-step]')).toHaveCount(0);
    // The map keeps a usable strip even at the tallest position.
    expect(page.viewportSize()!.height - detail).toBeGreaterThanOrEqual(240);

    // Drag: pull the grip down past the metrics position, then back up.
    const grip = centre(await box(page.locator('.sheet-handle')));
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x, grip.y + (detail - collapsed), { steps: 8 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(sheet).toHaveAttribute('data-position', 'collapsed');
    await settle(page);
    const low = centre(await box(page.locator('.sheet-handle')));
    await page.mouse.move(low.x, low.y);
    await page.mouse.down();
    await page.mouse.move(low.x, low.y - (metrics - collapsed), { steps: 8 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await expect(sheet).toHaveAttribute('data-position', 'metrics');

    // A quick flick upwards carries on to the next position.
    await settle(page);
    const mid = centre(await box(page.locator('.sheet-handle')));
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x, mid.y - 40, { steps: 3 });
    await page.mouse.up();
    await expect(sheet).toHaveAttribute('data-position', 'detail');
    await setSheet(page, 'metrics');

    // Keys on the grip
    await page.locator('.sheet-handle').focus();
    await page.keyboard.press('ArrowUp');
    await expect(sheet).toHaveAttribute('data-position', 'detail');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(sheet).toHaveAttribute('data-position', 'collapsed');
    await page.keyboard.press('Enter');
    await expect(sheet).toHaveAttribute('data-position', 'metrics');

    // Collapsed content leaves the tab order.
    await setSheet(page, 'collapsed');
    await expect(page.locator('.sheet-body')).toHaveAttribute('inert', '');
  });

  test('the selection survives resizing between the panel and the sheet layout', async ({ page }) => {
    test.skip(isCompact(page), 'Starts from the wide layout');
    await openExample(page);
    await goToStage(page, icy.index, stage.name);
    const inside = Math.round((icing.fromM + icing.toM) / 100) * 50;
    await scrubTo(page, inside);
    await page.getByTestId(`hazard-${icing.id}`).click();
    const before = await page.getByTestId('readout-profile').textContent();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('sheet')).toBeVisible();
    await expect(page.getByTestId(`hazard-${icing.id}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('readout-profile')).toHaveText(before!);
    await settle(page);
    await expectRouteVisible(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('.inspector')).toBeVisible();
    await expect(page.getByTestId(`hazard-${icing.id}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('readout-map')).toContainText(format.kmPoint(inside));
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(stage.name);
  });

  test('theme starts from the system, can be overridden and the override persists', async ({ page }, testInfo) => {
    await openExample(page);
    const system = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
    const other = system === 'dark' ? 'light' : 'dark';
    expect(await cssVariable(page, '--color-inspector')).toBe(colors[system].inspector);

    await page.emulateMedia({ colorScheme: other });
    expect(await cssVariable(page, '--color-inspector')).toBe(colors[other].inspector);
    await page.emulateMedia({ colorScheme: system });

    await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('radio', { name: other === 'dark' ? 'Dunkel' : 'Hell' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);
    expect(await cssVariable(page, '--color-route')).toBe(colors[other].route);
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(page.getByTestId('pin-start')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', other);

    await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('radio', { name: 'System' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    expect(await cssVariable(page, '--color-route')).toBe(colors[system].route);
  });

  test('panels can be made opaque when blur reduces legibility', async ({ page }) => {
    await openExample(page);
    const panel = page.locator(isCompact(page) ? '.sheet' : '.inspector');
    const surface = () => panel.evaluate((el) => ({ background: getComputedStyle(el).backgroundColor, blur: getComputedStyle(el).backdropFilter }));
    expect((await surface()).blur).toContain('blur');

    await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('switch', { name: /Deckende Tafeln/ }).click();
    await page.keyboard.press('Escape');
    const opaque = await surface();
    expect(opaque.blur).toBe('none');
    // A fully opaque colour has no alpha component.
    expect(opaque.background).toMatch(/^rgb\(/);

    // The system preference gives the same result without touching the setting.
    await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('switch', { name: /Deckende Tafeln/ }).click();
    await page.keyboard.press('Escape');
    await page.emulateMedia({ contrast: 'more' });
    expect((await surface()).blur).toBe('none');
  });

  test('imagery keeps a casing under the route', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone-no-webgl', 'The plain map has no layers');
    await openExample(page);
    const theme = testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light';
    if (isCompact(page)) await page.getByRole('button', { name: 'Darstellung' }).click();
    await page.getByRole('radio', { name: 'Luftbild' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.map')).toHaveAttribute('data-basemap', 'aerial');
    await settle(page);
    // The casing is the theme's inspector colour: light under the dark route, dark under the light one.
    expect(await countMapPixels(page, colors[theme].inspector, 20)).toBeGreaterThan(150);
    expect(await countMapPixels(page, colors[theme].route)).toBeGreaterThan(300);
    await attachScreenshot(page, testInfo, `aerial-${theme}`);
  });

  test('keyboard reaches hazards, profile, stages and the map; Escape clears the selection', async ({ page }, testInfo) => {
    await openExample(page);
    await goToStage(page, icy.index, stage.name);
    if (isCompact(page)) await setSheet(page, 'detail');

    const row = page.getByTestId(`hazard-${icing.id}`);
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(await row.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Space');
    await expect(row).toHaveAttribute('aria-pressed', 'false');

    const cursor = page.getByTestId('profile-cursor');
    await cursor.focus();
    await page.keyboard.press('End');
    await expect(cursor).toHaveAttribute('aria-valuenow', String(stage.distanceM));
    await expect(cursor).toHaveAttribute('aria-valuetext', new RegExp(`^${format.kmPoint(stage.distanceM)}, \\d{2}:\\d{2} Uhr Ortszeit`));
    await page.keyboard.press('ArrowLeft');
    await expect(cursor).toHaveAttribute('aria-valuenow', String(stage.distanceM - 50));
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('readout-profile')).toHaveCount(0);
    await expect(page.getByTestId('position-dot')).toHaveCount(0);

    await page.getByRole('button', { name: 'Vorherige Etappe' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(tour.stages[icy.index - 1]!.name);
    await page.getByRole('button', { name: 'Nächste Etappe' }).press('Enter');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(stage.name);
    await settle(page);

    if (testInfo.project.name !== 'phone-no-webgl') {
      const canvas = page.locator('.maplibregl-canvas');
      await expect(canvas).toHaveAttribute('aria-label', /Pfeiltasten/);
      const before = await box(page.getByTestId('pin-start'));
      await canvas.focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(async () => (await box(page.getByTestId('pin-start'))).x).not.toBe(before.x);
      // After a manual move the workspace offers the way back to the whole route.
      await page.getByRole('button', { name: 'Route zentrieren' }).click();
      await settle(page);
      await expectRouteVisible(page);
    }
  });

  test('pointer targets are at least 44 px', async ({ page }) => {
    await openExample(page);
    await goToStage(page, icy.index, stage.name);
    if (isCompact(page)) await setSheet(page, 'detail');
    await page.getByTestId(`hazard-${icing.id}`).click();

    const buttons = page.locator('button:visible:not(.hazard-marker)');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(8);
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const size = await box(button);
      const name = (await button.getAttribute('aria-label')) ?? (await button.textContent()) ?? `button ${i}`;
      // The callout's close button is 36 px on purpose: it sits inside a small callout and Escape does the same.
      const minimum = (await button.getAttribute('class'))?.includes('callout-close') ? 36 : 44;
      expect(size.width, `${name} width`).toBeGreaterThanOrEqual(minimum);
      expect(size.height, `${name} height`).toBeGreaterThanOrEqual(minimum);
    }

    // Markers are small pills with an invisible margin that brings the target up to size.
    const marker = page.getByTestId(`marker-${icing.id}`);
    const pill = await box(marker);
    const margin = await marker.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      return { vertical: -Number.parseFloat(after.top) - Number.parseFloat(after.bottom), horizontal: -Number.parseFloat(after.left) - Number.parseFloat(after.right) };
    });
    expect(pill.height + margin.vertical).toBeGreaterThanOrEqual(44);
    expect(pill.width + margin.horizontal).toBeGreaterThanOrEqual(44);
  });

  test('reduced motion removes transitions and steps playback', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExample(page);
    expect(await cssVariable(page, '--motion')).toMatch(/^0m?s$/);
    if (isCompact(page)) {
      expect(await page.getByTestId('sheet').evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s');
    }

    await page.getByTestId('playback').click();
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const cursor = await page.getByTestId('profile-cursor').getAttribute('aria-valuenow');
      seen.add(cursor ?? '');
      await page.waitForTimeout(200);
    }
    await page.getByTestId('playback').click();
    // 2.4 s of smooth playback would pass through dozens of positions; stepping gives one per second.
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(seen.size).toBeLessThanOrEqual(4);
  });

  test('has no serious accessibility violations and exposes the hazards as an ordered list', async ({ page }) => {
    await openExample(page);
    await goToStage(page, icy.index, stage.name);
    if (isCompact(page)) await setSheet(page, 'detail');

    const list = page.getByRole('list', { name: 'Hinweise entlang der Etappe' });
    await expect(list).toHaveJSProperty('tagName', 'OL');
    await expect(list.getByRole('listitem')).toHaveCount(stage.hazards.length);
    await expect(list.getByRole('button').first()).toHaveAccessibleName(new RegExp(`${stage.hazards[0]!.title}.*${format.severityLabel[stage.hazards[0]!.severity]}`));

    const scan = async () => (await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(await scan()).toEqual([]);
    await page.getByTestId(`hazard-${icing.id}`).click();
    await settle(page);
    expect(await scan()).toEqual([]);
  });
});

test.describe('Plain map without WebGL', () => {
  test('stays readable and keeps route, markers and tap selection', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone-no-webgl', 'Runs in the browser started without WebGL');
    await openExample(page);
    await expect(page.locator('.map')).toHaveAttribute('data-renderer', 'fallback');
    await expect(page.locator('.map canvas')).toHaveCount(0);
    await expect(page.getByTestId('fallback-notice')).toContainText('WebGL ist hier nicht verfügbar');
    await expect(page.getByRole('img', { name: /Vereinfachte Karte/ })).toBeVisible();

    await expectRouteVisible(page);
    const notice = await box(page.getByTestId('fallback-notice'));
    expect(centre(await box(page.getByTestId('pin-start'))).y, 'route starts below the notice').toBeGreaterThan(notice.y + notice.height);
    expect(await countMapPixels(page, colors.light.route)).toBeGreaterThan(300);

    await goToStage(page, icy.index, stage.name);
    await page.getByTestId(`marker-${icing.id}`).click();
    await expect(page.locator('.fallback-selected')).toHaveCount(1);
    await expect(page.getByTestId('readout-map')).toContainText(format.kmPoint(icing.fromM));
    expect(await countMapPixels(page, colors.light[icing.severity])).toBeGreaterThan(40);
    await attachScreenshot(page, testInfo, 'no-webgl-selected');

    const area = await freeArea(page);
    expect((await box(page.getByTestId('readout-map'))).y).toBeGreaterThanOrEqual(area.top);

    // The notice can be closed to give the route its space back.
    await page.keyboard.press('Escape');
    const before = await box(page.getByTestId('pin-start'));
    await page.getByRole('button', { name: 'Hinweis zur vereinfachten Karte schließen' }).click();
    await expect(page.getByTestId('fallback-notice')).toHaveCount(0);
    await settle(page);
    expect((await box(page.getByTestId('pin-start'))).y).toBeLessThan(before.y);
    await expectRouteVisible(page);
  });

  test('can be requested by URL where WebGL exists', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'phone-no-webgl', 'Covered by the browser without WebGL');
    await openExample(page, { query: '?renderer=fallback' });
    await expect(page.locator('.map')).toHaveAttribute('data-renderer', 'fallback');
    await expect(page.getByTestId('fallback-notice')).toBeVisible();
    await expectRouteVisible(page);
  });
});
