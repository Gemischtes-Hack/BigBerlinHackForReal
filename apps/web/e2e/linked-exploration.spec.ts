import { expect, test } from '@playwright/test';
import * as format from '../src/tour/format.ts';
import { momentAt } from '../src/tour/geometry.ts';
import { evidenceFor } from '../src/tour/model.ts';
import { loadExampleTour } from '../src/tour/source.ts';
import { attachScreenshot, box, centre, expectSameReadout, isCompact, openExample, readout, scrubTo, setSheet, settle, tap } from './support.ts';

const tour = loadExampleTour();
const stage = tour.stages[0]!;
const icing = stage.hazards.find((h) => h.kind === 'icing')!;

/** What the fixture says about a distance, formatted the way the client shows it. */
function expected(distanceM: number) {
  const moment = momentAt(stage.profile, distanceM);
  const weather = moment.weather!;
  return {
    distance: format.kmPoint(distanceM),
    time: `${format.clock(moment.time, tour.timeZone)} Uhr Ortszeit der Route, ${format.zoneName(moment.time, tour.timeZone)}`,
    elevation: format.metres(moment.elevationM),
    temperature: `${format.temperature(weather.temperatureC)}, gefühlt ${format.temperature(weather.apparentTemperatureC)}`,
    wind: `${format.speed(weather.windKmh)}, Böen ${format.speed(weather.gustKmh)}`,
    precipitation: format.precipitation(weather.precipitationMmH),
    'freezing-level': format.metres(weather.freezingLevelM),
  };
}

test.describe('Requirement: Linked exploration', () => {
  test.beforeEach(async ({ page }) => {
    await openExample(page);
    // The profile and the hazard list share the sheet on a phone.
    if (isCompact(page)) await setSheet(page, 'metrics');
  });

  test('acceptance: tapping an icy segment shows the same interval, route-local time and conditions on map and profile', async ({ page }, testInfo) => {
    // Find a screen point on the icy stretch where no other hazard applies and no marker sits:
    // put the place there with the keyboard, note where it is on the map, then clear.
    let target = 0;
    let onRoute = { x: 0, y: 0 };
    for (const candidate of [1000, 600, 1400, 2000, 300]) {
      expect(stage.hazards.filter((h) => candidate >= h.fromM && candidate <= h.toM)).toEqual([icing]);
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
    expect(shown.interval).toContain(`${icing.label} · ${format.kmRange(icing.fromM, icing.toM)}`);
    const tappedKm = Number(shown.distance!.replace('km ', '').replace(',', '.'));
    expect(Math.abs(tappedKm * 1000 - target)).toBeLessThanOrEqual(100);
    for (const field of ['temperature', 'wind', 'precipitation', 'freezing-level']) expect(shown[field], field).toBeTruthy();

    // The list names the hazard's time window in route time and its source.
    await expect(page.getByTestId(`hazard-${icing.id}`)).toContainText(format.hazardWhere(icing, tour.timeZone));
    await expect(page.getByTestId('hazard-evidence')).toContainText(evidenceFor(tour, icing.evidenceId)!.model!);
    await attachScreenshot(page, testInfo, 'tap-icy-segment');
  });

  test('acceptance: scrubbing the profile shows the same interval, route-local time and conditions on map and profile', async ({ page }, testInfo) => {
    await scrubTo(page, 3200);
    const first = await expectSameReadout(page);
    expect(first).toMatchObject(expected(3200));
    // The browser runs in Los Angeles; a device-local clock would read nine hours earlier.
    expect(first.time).toContain(format.clock(momentAt(stage.profile, 3200).time, 'Europe/Zurich'));
    expect(first.time).not.toContain(format.clock(momentAt(stage.profile, 3200).time, 'America/Los_Angeles'));
    for (const hazard of stage.hazards.filter((h) => 3200 >= h.fromM && 3200 <= h.toM)) {
      expect(first.interval).toContain(`${hazard.label} · ${format.kmRange(hazard.fromM, hazard.toM)}`);
    }
    const dotBefore = centre(await box(page.getByTestId('position-dot')));

    // Pointer: press in the middle of the plot and drag towards the end.
    const plot = await box(page.locator('.profile-slider'));
    await page.mouse.move(plot.x + plot.width * 0.5, plot.y + plot.height / 2);
    await page.mouse.down();
    await page.mouse.move(plot.x + plot.width * 0.82, plot.y + plot.height / 2, { steps: 6 });
    await page.mouse.up();
    const second = await expectSameReadout(page);
    const scrubbedM = Number(second.distance!.replace('km ', '').replace(',', '.')) * 1000;
    expect(Math.abs(scrubbedM - stage.distanceM * 0.82)).toBeLessThanOrEqual(150);
    expect(second.interval).toContain('Gefühlt unter');
    expect(second.interval).not.toContain(icing.label);

    // The place on the map followed the cursor.
    const dotAfter = centre(await box(page.getByTestId('position-dot')));
    expect(Math.hypot(dotAfter.x - dotBefore.x, dotAfter.y - dotBefore.y)).toBeGreaterThan(20);
    await attachScreenshot(page, testInfo, 'scrub-profile');
  });

  test('list, map marker and profile band select the same hazard', async ({ page }) => {
    if (isCompact(page)) await setSheet(page, 'detail');
    const snow = stage.hazards.find((h) => h.kind === 'snow-slope')!;
    const row = page.getByTestId(`hazard-${snow.id}`);
    const marker = page.getByTestId(`marker-${snow.id}`);

    await row.click();
    await expect(marker).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('profile-selected-interval')).toHaveAttribute('data-from', String(snow.fromM));
    expect((await expectSameReadout(page)).distance).toBe(format.kmPoint(snow.fromM));

    // Leaving the interval with the cursor releases it everywhere.
    await scrubTo(page, 500);
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await expect(marker).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('profile-selected-interval')).toHaveCount(0);

    // Dismiss the callout so it cannot cover the marker, then select from the map. On a phone the
    // markers need the larger map of the metrics position: at the detail position four 44 px
    // targets do not always fit along the route, and the list is then the way to select.
    await page.keyboard.press('Escape');
    if (isCompact(page)) await setSheet(page, 'metrics');
    await marker.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    await expect(marker).toHaveAccessibleName(`Hinweis 2 ${snow.label} , Gefahr, ${format.kmRange(snow.fromM, snow.toM)}`);
    await expect(page.getByTestId('profile-selected-interval')).toHaveAttribute('data-to', String(snow.toM));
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
    await expect.poll(async () => Number(await page.getByTestId('profile-cursor').getAttribute('aria-valuenow')), { timeout: 8000 }).toBeGreaterThan(300);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');

    const paused = await expectSameReadout(page);
    await page.waitForTimeout(500);
    expect(await readout(page, 'profile')).toEqual(paused);
    expect(paused.time! > `${format.clock(stage.departure, tour.timeZone)} Uhr`).toBe(true);

    // Scrubbing takes over from a running playback.
    await play.click();
    await scrubTo(page, 2000);
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    expect((await expectSameReadout(page)).distance).toBe('km 2,0');
  });

  test('missing and stale weather stay visible as such in both views', async ({ page }) => {
    const second = tour.stages[1]!;
    const third = tour.stages[2]!;
    expect(evidenceFor(tour, second.weatherEvidenceId)!.status).toBe('unavailable');
    expect(evidenceFor(tour, third.weatherEvidenceId)!.status).toBe('stale');

    await page.getByRole('button', { name: 'Nächste Etappe' }).click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(format.stageName(second));
    await settle(page);
    await scrubTo(page, 1000);
    const missing = await expectSameReadout(page);
    expect(missing.weather).toBe('Wetter nicht geprüft · Quelle nicht erreichbar');
    expect(missing.temperature).toBeUndefined();
    expect(missing['freezing-level']).toBeUndefined();
    // Place and time are still known: they come from the route, not from the weather.
    expect(missing.time).toContain(format.clock(momentAt(second.profile, 1000).time, tour.timeZone));

    await page.getByRole('button', { name: 'Nächste Etappe' }).click();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(format.stageName(third));
    await settle(page);
    await expect(page.getByTestId('position-dot')).toHaveCount(0);
    await scrubTo(page, 2000);
    const stale = await expectSameReadout(page);
    expect(stale['weather-age']).toContain('Wetter veraltet · Stand');
    expect(stale.temperature).toBeTruthy();

    if (isCompact(page)) await setSheet(page, 'detail');
    const note = page.getByTestId('weather-evidence');
    await expect(note).toContainText('veraltet');
    await expect(note).toContainText(evidenceFor(tour, third.weatherEvidenceId)!.model!);
  });

  test('example data is labelled and never called safe', async ({ page }) => {
    await expect(page.getByTestId('synthetic-badge')).toHaveText('Beispieldaten');
    if (isCompact(page)) await setSheet(page, 'detail');
    await expect(page.getByTestId('weather-evidence')).toContainText('Erzeugte Beispieldaten');
    await expect(page.locator('body')).not.toContainText(/\bsicher\b/i);
  });
});
