import { expect, test } from '@playwright/test';
import { TOUR_SCHEMA_VERSION } from '@wander/contracts';
import * as format from '../src/tour/format.ts';
import { momentAt } from '../src/tour/geometry.ts';
import { expectedAt, first, icing, icy, tour, unchecked } from './fixture.ts';
import {
  AFTER_EXPIRY,
  attachScreenshot,
  box,
  centre,
  expectSameReadout,
  goToStage,
  isCompact,
  openExample,
  readout,
  signIn,
  scrubTo,
  setSheet,
  tap,
} from './support.ts';

test.describe('Requirement: Linked exploration', () => {
  test.beforeEach(async ({ page }) => {
    await openExample(page);
    // The profile and the hazard list share the sheet on a phone.
    if (isCompact(page)) await setSheet(page, 'metrics');
  });

  test('acceptance: tapping an icy segment shows the same interval, route-local time and conditions on map and profile', async ({ page }, testInfo) => {
    await goToStage(page, icy.index, icy.stage.name);

    // Find a screen point on the icy stretch that no marker covers: put the place there with the
    // keyboard, note where it is on the map, then clear.
    let target = 0;
    let onRoute = { x: 0, y: 0 };
    const span = icing.toM - icing.fromM;
    for (const share of [0.5, 0.2, 0.8, 0.35, 0.65]) {
      const candidate = Math.round((icing.fromM + span * share) / 50) * 50;
      await scrubTo(page, candidate);
      const point = centre(await box(page.getByTestId('position-dot')));
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('position-dot')).toHaveCount(0);
      const onMap = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.map-canvas, .map-fallback'), point);
      if (onMap) {
        target = candidate;
        onRoute = point;
        break;
      }
    }
    expect(target, 'a point of the icy stretch that is not under a marker').toBeGreaterThan(0);
    await expect(page.getByTestId(`hazard-${icing.id}`)).toHaveAttribute('aria-pressed', 'false');

    await tap(page, onRoute);

    // The same interval on all three surfaces.
    await expect(page.getByTestId(`hazard-${icing.id}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`marker-${icing.id}`)).toHaveAttribute('aria-pressed', 'true');
    const interval = page.getByTestId('profile-selected-interval');
    await expect(interval).toHaveAttribute('data-from', String(icing.fromM));
    await expect(interval).toHaveAttribute('data-to', String(icing.toM));

    // The same words in both views.
    const shown = await expectSameReadout(page);
    expect(shown.interval).toContain(`${icing.title} · ${format.kmRange(icing.fromM, icing.toM)}`);
    const tappedM = Number(shown.distance!.replace('km ', '').replace(',', '.')) * 1000;
    expect(Math.abs(tappedM - target)).toBeLessThanOrEqual(100);
    for (const field of ['temperature', 'wind', 'precipitation', 'freezing-level']) expect(shown[field], field).toBeTruthy();

    // The list gives the hazard's time window and the planned passage in route time, and each source.
    if (isCompact(page)) await setSheet(page, 'detail');
    const row = page.getByTestId(`hazard-${icing.id}`);
    await expect(row).toContainText(format.hazardWhere(icing, tour.timeZone));
    await expect(row.getByTestId('hazard-passage')).toHaveText(format.hazardPassageText(icing, tour.timeZone)!);
    for (const id of icing.evidenceIds) {
      await expect(page.getByTestId('hazard-evidence')).toContainText(format.evidenceLine(tour.evidence[id]!, tour.timeZone));
    }
    await attachScreenshot(page, testInfo, 'tap-icy-segment');
  });

  test('acceptance: scrubbing the profile shows the same interval, route-local time and conditions on map and profile', async ({ page }, testInfo) => {
    await goToStage(page, icy.index, icy.stage.name);
    const inside = Math.round((icing.fromM + icing.toM) / 100) * 50;
    await scrubTo(page, inside);
    const shown = await expectSameReadout(page);
    expect(shown).toMatchObject(expectedAt(icy.stage, inside));
    expect(shown.interval).toContain(`${icing.title} · ${format.kmRange(icing.fromM, icing.toM)}`);
    // The browser runs in Los Angeles; a device-local clock would read nine hours earlier.
    const at = momentAt(icy.stage, inside).at;
    expect(shown.time).toContain(format.clock(at, 'Europe/Zurich'));
    expect(shown.time).not.toContain(format.clock(at, 'America/Los_Angeles'));
    const dotBefore = centre(await box(page.getByTestId('position-dot')));

    // Pointer: press in the plot and drag to a place outside the hazard.
    const outsideShare = icing.fromM / icy.stage.distanceM > 0.5 ? 0.12 : 0.9;
    const plot = await box(page.locator('.profile-slider'));
    await page.mouse.move(plot.x + plot.width * 0.5, plot.y + plot.height / 2);
    await page.mouse.down();
    await page.mouse.move(plot.x + plot.width * outsideShare, plot.y + plot.height / 2, { steps: 6 });
    await page.mouse.up();
    const moved = await expectSameReadout(page);
    const scrubbedM = Number(moved.distance!.replace('km ', '').replace(',', '.')) * 1000;
    expect(Math.abs(scrubbedM - icy.stage.distanceM * outsideShare)).toBeLessThanOrEqual(100);
    expect(moved.interval).toBe('Kein Hinweis für diese Stelle erfasst');

    // The place on the map followed the cursor.
    const dotAfter = centre(await box(page.getByTestId('position-dot')));
    expect(Math.hypot(dotAfter.x - dotBefore.x, dotAfter.y - dotBefore.y)).toBeGreaterThan(20);
    await attachScreenshot(page, testInfo, 'scrub-profile');
  });

  test('list, map marker and profile band select the same hazard', async ({ page }) => {
    await goToStage(page, icy.index, icy.stage.name);
    if (isCompact(page)) await setSheet(page, 'detail');
    const row = page.getByTestId(`hazard-${icing.id}`);
    const marker = page.getByTestId(`marker-${icing.id}`);

    await row.click();
    await expect(marker).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('profile-selected-interval')).toHaveAttribute('data-from', String(icing.fromM));
    expect((await expectSameReadout(page)).distance).toBe(format.kmPoint(icing.fromM));

    // Leaving the interval with the cursor releases it everywhere.
    await scrubTo(page, 0);
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await expect(marker).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('profile-selected-interval')).toHaveCount(0);

    // Dismiss the callout so it cannot cover the marker, then select from the map.
    await page.keyboard.press('Escape');
    if (isCompact(page)) await setSheet(page, 'metrics');
    await marker.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(marker).toHaveAccessibleName(
      `Hinweis 1 ${icing.title} , ${format.severityLabel[icing.severity]}, ${format.kmRange(icing.fromM, icing.toM)}`,
    );
    await expect(page.getByTestId('profile-selected-interval')).toHaveAttribute('data-to', String(icing.toM));
    // Pressing the row again releases it; the callout may cover the marker on a small map.
    if (isCompact(page)) await setSheet(page, 'detail');
    await row.click();
    await expect(marker).toHaveAttribute('aria-pressed', 'false');
  });

  test('playback follows the route clock on map and profile and can be paused', async ({ page }) => {
    const play = page.getByTestId('playback');
    await expect(play).toHaveAccessibleName('Etappe abspielen');
    await play.click();
    await expect(play).toHaveAccessibleName('Wiedergabe anhalten');
    await expect.poll(async () => Number(await page.getByTestId('profile-cursor').getAttribute('aria-valuenow')), { timeout: 8000 }).toBeGreaterThan(150);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');

    const paused = await expectSameReadout(page);
    await page.waitForTimeout(500);
    expect(await readout(page, 'profile')).toEqual(paused);
    expect(paused.time! > `${format.clock(first.departureAt, tour.timeZone)} Uhr`).toBe(true);

    // Scrubbing takes over from a running playback.
    await play.click();
    await scrubTo(page, 2000);
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    expect((await expectSameReadout(page)).distance).toBe('km 2,0');
  });

  test('weather that was not checked stays visible as such in both views', async ({ page }) => {
    await goToStage(page, unchecked.index, unchecked.stage.name);
    await expect(page.getByTestId('position-dot')).toHaveCount(0);
    await scrubTo(page, 1000);
    const missing = await expectSameReadout(page);
    expect(missing.weather).toBe('Wetter nicht geprüft');
    expect(missing.temperature).toBeUndefined();
    expect(missing['freezing-level']).toBeUndefined();
    // Place and time are still known: they come from the route, not from the weather.
    expect(missing.time).toContain(format.clock(momentAt(unchecked.stage, 1000).at, tour.timeZone));

    if (isCompact(page)) await setSheet(page, 'detail');
    const gap = unchecked.stage.unassessed[0]!;
    const list = page.getByTestId('unassessed');
    await expect(list).toContainText(`Nicht geprüft · ${format.kmRange(gap.fromM, gap.toM)}`);
    await expect(list).toContainText(format.unassessedCategories(gap));
    await expect(list).toContainText(gap.reason);

    // Each weather source keeps its own model and status; the unreachable one says why.
    for (const evidence of Object.values(tour.evidence).filter((e) => e.kind === 'weather')) {
      const line = page.getByTestId(`evidence-${evidence.id}`);
      await expect(line).toContainText(format.evidenceLine(evidence, tour.timeZone));
      if (evidence.detail) await expect(line).toContainText(evidence.detail);
    }
    await expect(page.getByTestId('evidence-ev-weather-b')).toHaveAttribute('data-status', 'unavailable');
  });

  test('example data is labelled and never called safe', async ({ page }) => {
    await expect(page.getByTestId('synthetic-badge')).toHaveText('Beispieldaten');
    if (isCompact(page)) await setSheet(page, 'detail');
    await expect(page.getByTestId('weather-evidence')).toContainText('Erzeugte Beispieldaten');
    await expect(page.locator('body')).not.toContainText(/\bsicher\b/i);
  });
});

test.describe('Evidence over time and unreadable documents', () => {
  test('forecasts whose validity has ended read as stale, with their issue time', async ({ page }) => {
    await openExample(page, { now: AFTER_EXPIRY });
    if (isCompact(page)) await setSheet(page, 'metrics');
    await scrubTo(page, 1000);
    const stale = await expectSameReadout(page);
    const source = tour.evidence[first.profile[0]!.weather.evidenceId]!;
    expect(stale['weather-age']).toBe(`Wetter veraltet · Stand ${format.stamp(source.issuedAt!, tour.timeZone)}`);
    expect(stale.temperature).toBeTruthy();

    if (isCompact(page)) await setSheet(page, 'detail');
    await expect(page.getByTestId(`evidence-${source.id}`)).toHaveAttribute('data-status', 'stale');
    await expect(page.getByTestId(`evidence-${source.id}`)).toContainText('veraltet');
    await expect(page.getByTestId(`evidence-${source.id}`)).toContainText(source.model!.name);
  });

  test('an incompatible schema version is explained instead of drawn', async ({ page }) => {
    await signIn(page);
    await page.goto('/?example=incompatible');
    const problem = page.getByTestId('tour-problem');
    await expect(problem).toHaveAttribute('data-kind', 'incompatible');
    await expect(problem.getByRole('alert')).toContainText('Diese Tour kann nicht geöffnet werden');
    await expect(problem).toContainText(`Unterstützt: wander.tour ${TOUR_SCHEMA_VERSION}`);
    await expect(page.locator('.map')).toHaveCount(0);
  });
});
