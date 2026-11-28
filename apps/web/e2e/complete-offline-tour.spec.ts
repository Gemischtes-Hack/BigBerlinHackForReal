/**
 * Requirement: Complete offline tour.
 * WHEN the user selects Für unterwegs speichern, closes the app and relaunches in airplane mode
 * THEN map, terrain, route, profile, cached weather and bulletin remain navigable with timestamps.
 */
import { EXAMPLE, expect, openSaved, saveExample, test } from './support/fixtures.ts';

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
  await expect(page.getByTestId(`saved-${EXAMPLE}`)).toContainText('Offline verfügbar');
  await expect(page.getByTestId(`saved-${EXAMPLE}`)).toContainText(DATE_TIME);
  await expect(page.getByTestId('catalog-unreachable')).toBeVisible();

  // Map and terrain: every tile comes from the pack on the device.
  await openSaved(page);
  await expect(page.getByTestId('tour-copy')).toContainText('Gerät offline');
  await expect(page.getByTestId('tour-copy')).toContainText(DATE_TIME);
  await expect(page.locator('.map canvas')).toBeVisible();
  await page.getByTestId('relief').click();
  await expect(page.getByTestId('relief')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('map')).toHaveAttribute('data-failed-tiles', '0');

  // Route and profile: the scrubber moves along the stages.
  const readout = page.getByTestId('profile-readout');
  await expect(readout).toContainText('Zermatt → Furi');
  await page.getByTestId('profile-scrubber').fill('4000');
  await expect(readout).toContainText('Hermettji → Schwarzsee');
  await expect(readout).toContainText('MESZ');

  // Cached weather with source, model and timestamps; outdated values are marked, gaps are kept.
  const weather = page.getByTestId('evidence-weather-stage-1');
  await expect(weather).toContainText('ICON-CH1 (synthetisch)');
  await expect(weather).toContainText(/Abgerufen 16\.10\.2026, 17:40 MESZ/);
  await expect(weather).toContainText(/Gültig 17\.10\.2026, 07:00 MESZ bis 17\.10\.2026, 10:00 MESZ/);
  await expect(weather).toHaveAttribute('data-freshness', 'stale');
  await expect(weather).toContainText('veraltet');
  await expect(page.getByTestId('stage-stage-2')).toContainText('nicht geprüft');
  await expect(page.getByTestId('stage-stage-2')).toContainText('nicht verfügbar');
  await expect(page.getByTestId('evidence-weather-stage-2')).toHaveAttribute('data-status', 'unavailable');
  await expect(page.getByTestId('hazard-hazard-icing-1')).toContainText('Vereiste Wegpassage');

  // Bulletin with timestamps, and the rights of what is stored.
  await expect(page.getByTestId('bulletin')).toContainText('Gefahrenstufe 2');
  await expect(page.getByTestId('evidence-bulletin-1')).toContainText(/Ausgegeben 16\.10\.2026, 17:00 MESZ/);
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

  // On the morning of the tour the stored forecast for stage 1 is valid, the one for stage 3 not yet.
  page = await phone.launch({ airplane: true });
  await page.clock.setFixedTime(new Date('2026-10-17T06:00:00Z'));
  await page.reload();
  await openSaved(page);
  await expect(page.getByTestId('evidence-weather-stage-1')).toHaveAttribute('data-freshness', 'current');
  await expect(page.getByTestId('evidence-weather-stage-1')).toContainText('gültig');
  await expect(page.getByTestId('evidence-weather-stage-3')).toHaveAttribute('data-freshness', 'upcoming');
  await expect(page.getByTestId('evidence-bulletin-1')).toHaveAttribute('data-freshness', 'current');

  // Two days later the same stored values are still shown, marked as outdated.
  await page.clock.setFixedTime(new Date('2026-10-19T06:00:00Z'));
  await page.goto(`${phone.server.url}/#/`);
  await page.reload();
  await openSaved(page);
  await expect(page.getByTestId('evidence-weather-stage-1')).toHaveAttribute('data-freshness', 'stale');
  await expect(page.getByTestId('evidence-bulletin-1')).toHaveAttribute('data-freshness', 'stale');
  await expect(page.getByTestId('stage-stage-1')).toContainText('3 °C');
});
