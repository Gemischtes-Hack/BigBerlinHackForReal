/**
 * Requirement: Complete offline tour.
 * WHEN the user selects Für unterwegs speichern, closes the app and relaunches in airplane mode
 * THEN map, terrain, route, profile, cached weather and bulletin remain navigable with timestamps.
 */
import { EXAMPLE, expect, openExamples, openSaved, saveExample, test } from './support/fixtures.ts';

const DATE_TIME = /\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}/;

test('a saved tour reopens after the app is closed, with the host gone and the network off', async ({ phone, browserName }, testInfo) => {
  let page = await phone.launch();
  await saveExample(page);

  await phone.kill();
  await phone.server.stop();
  const requestsBefore = phone.server.requests.length;

  page = await phone.launch({ airplane: true });
  const packResponses: Array<{ url: string; status: number; fromWorker: boolean }> = [];
  page.on('response', (response) => {
    if (response.url().includes('/offline/packs/')) {
      packResponses.push({ url: response.url(), status: response.status(), fromWorker: response.fromServiceWorker() });
    }
  });

  await expect(page.getByTestId('network')).toHaveText('Offline');
  await expect(page.getByTestId(`saved-${EXAMPLE}`)).toContainText('Heruntergeladen');
  await expect(page.getByTestId(`saved-${EXAMPLE}`)).toContainText(DATE_TIME);
  await openExamples(page);
  await expect(page.getByTestId('catalog-unreachable')).toBeVisible();

  // Map and terrain: every tile comes from the pack on the device.
  await openSaved(page);
  await expect(page.getByTestId('tour-copy')).toContainText('Gerät offline');
  await expect(page.getByTestId('tour-copy')).toContainText(DATE_TIME);
  await expect(page.getByTestId('map').locator('canvas')).toBeVisible();
  await page.getByTestId('relief').click();
  await expect(page.getByTestId('relief')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('map')).toHaveAttribute('data-failed-tiles', '0');
  if (browserName === 'chromium') {
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 46.021, longitude: 7.749, accuracy: 12 });
    await page.getByRole('button', { name: 'Aktuellen Standort anzeigen' }).click();
    await expect(page.getByRole('img', { name: 'Aktueller Standort' })).toBeVisible();
  }

  // The stored conditions sit below the map: the screen has to scroll for the user, not only for a script.
  const screen = page.locator('.shell-main');
  expect(await screen.evaluate((element) => getComputedStyle(element).overflowY === 'auto' && element.scrollHeight > element.clientHeight)).toBe(true);
  if (browserName === 'chromium') {
    // An unmodified wheel scroll over the embedded map must scroll the page.
    await page.getByTestId('map').locator('canvas').hover();
    const before = await screen.evaluate((element) => element.scrollTop);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBeGreaterThan(before);
  }

  // Route and profile: the scrubber moves along the stages and shows what is stored for that place.
  const readout = page.getByTestId('profile-readout');
  await expect(readout).toContainText('Zermatt → Furi');
  await expect(readout).toContainText('°C');
  await page.getByTestId('profile-scrubber').fill('6000');
  await expect(readout).toContainText('Hermetje → Schwarzsee');
  await expect(readout).toContainText('MESZ');
  await expect(readout).toContainText('Wetter an dieser Stelle nicht geprüft');

  // Cached weather with source, model and timestamps. Outdated values are marked; gaps stay gaps.
  const weather = page.getByTestId('weather-stage-1');
  await expect(weather).toContainText('Beispielmodell A');
  await expect(weather).toContainText('Ausgegeben 09.10.2026, 17:00 MESZ');
  await expect(weather).toContainText('Gültig 09.10.2026, 17:00 MESZ bis 11.10.2026, 02:00 MESZ');
  await expect(weather).toContainText('Abgerufen 09.10.2026, 20:05 MESZ');
  await expect(weather).toContainText('veraltet');
  await expect(page.getByTestId('weather-stage-3')).toContainText('nicht geprüft');
  await expect(page.getByTestId('unassessed-stage-3')).toContainText('Wetter für diesen Abschnitt nicht geprüft');
  const gaps = page.getByTestId('gaps');
  await expect(gaps).toHaveJSProperty('open', false);
  await gaps.locator('summary').click();
  await expect(gaps).toHaveJSProperty('open', true);
  await expect(gaps).toContainText('Beispielmodell A: teilweise geprüft');
  await expect(page.getByTestId('evidence-ev-weather-a')).toHaveAttribute('data-status', 'stale');
  await expect(page.getByTestId('evidence-ev-weather-b')).toHaveAttribute('data-status', 'unavailable');
  await expect(page.getByTestId('evidence-ev-weather-b')).toContainText('nicht geprüft');
  await expect(page.getByTestId('evidence-ev-weather-b')).toContainText('Die Quelle war beim Abruf nicht erreichbar');
  await expect(page.getByTestId('hazard-hazard-icing')).toContainText('Vereisung im Schatten');
  await expect(page.getByTestId('hazard-hazard-icing')).toContainText('Geplante Passage 09:53 bis 10:06 MESZ');

  // Bulletin with timestamps, and the rights of what is stored.
  await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 2');
  await expect(page.getByTestId('bulletin')).toContainText('Ausgegeben 09.10.2026, 17:00 MESZ');
  await expect(page.getByTestId('bulletin')).toContainText('Abgerufen 09.10.2026, 20:05 MESZ');
  await expect(page.getByTestId('bulletin').locator('.card')).toHaveAttribute('data-status', 'stale');
  await expect(page.getByTestId('sources')).toContainText('Offline-Nutzung erlaubt');

  await page.screenshot({ path: testInfo.outputPath('tour-offline.png'), fullPage: true });

  // Nothing reached the host after it went away.
  expect(phone.server.requests.length).toBe(requestsBefore);
  if (browserName === 'chromium') {
    const tiles = packResponses.filter((response) => response.url.endsWith('.png'));
    expect(tiles.length).toBeGreaterThan(8);
    expect(packResponses.every((response) => response.status === 200 && response.fromWorker)).toBe(true);
  }

  // The diagnostics record states the conditions of this run.
  await page.goto(`${phone.server.url}/#/diagnose`);
  await expect(page.getByTestId('diag-online')).toHaveText('offline');
  await expect(page.getByTestId('diag-shell')).toContainText('bereit');
  await expect(page.getByTestId('diag-record')).toContainText('"health": "complete"');
});

test('stored weather is shown as valid inside its interval and as outdated after it', async ({ phone }) => {
  let page = await phone.launch();
  await saveExample(page);
  await phone.kill();
  await phone.server.stop();

  // On the morning of the tour the stored forecast and bulletin are within their validity.
  page = await phone.launch({ airplane: true });
  await page.clock.setFixedTime(new Date('2026-10-10T07:00:00Z'));
  await page.reload();
  await openSaved(page);
  await expect(page.getByTestId('evidence-ev-weather-a')).toHaveAttribute('data-status', 'ok');
  await expect(page.getByTestId('evidence-ev-weather-a')).toContainText('teilweise geprüft');
  await expect(page.getByTestId('evidence-ev-daylight')).toContainText('geprüft');
  await expect(page.getByTestId('bulletin').locator('.card')).toHaveAttribute('data-status', 'ok');

  // Two days later the same stored values are still shown, marked as outdated. Sources without expiry stay as they were.
  await page.clock.setFixedTime(new Date('2026-10-12T06:00:00Z'));
  await page.goto(`${phone.server.url}/#/`);
  await page.reload();
  await openSaved(page);
  await expect(page.getByTestId('evidence-ev-weather-a')).toHaveAttribute('data-status', 'stale');
  await expect(page.getByTestId('evidence-ev-weather-a')).toContainText('veraltet');
  await expect(page.getByTestId('evidence-ev-route')).toHaveAttribute('data-status', 'ok');
  await expect(page.getByTestId('bulletin').locator('.card')).toHaveAttribute('data-status', 'stale');
  await expect(page.getByTestId('weather-stage-1')).toContainText('°C');
  await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 2');
});
