import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openExample } from './support.ts';

// Answers recorded from apps/api (`source=recorded`, no keys), keyed by departure shift.
const answers = new Map(
  ['0', '-15'].map((shift) => [shift, readFileSync(new URL(`./forecast/start${shift}.json`, import.meta.url), 'utf8')]),
);
const NOW = new Date('2026-11-28T15:00:00Z');

test('a 15 minute earlier start is withheld and its timed hazard shows on map and profile', async ({ page }, testInfo) => {
  await page.route('**/forecast/example/start**', (route) => {
    const shift = new URL(route.request().url()).searchParams.get('departureShiftMin') ?? '0';
    const body = answers.get(shift);
    return body ? route.fulfill({ contentType: 'application/json', body }) : route.fulfill({ status: 404 });
  });
  await openExample(page, { query: '?forecast=1', now: NOW });

  const forecast = page.getByTestId('forecast');
  await expect(page.getByTestId('forecast-answer')).toHaveText(/^Suggested start .* 08:00$/);
  await expect(forecast).toHaveAttribute('data-suggested', 'true');
  await expect(page.getByTestId('forecast-source')).toContainText('Recorded 28 Nov 15:22');

  await forecast.getByText(/Start .* · change/).click();
  await page.getByTestId('departure-shift').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('forecast-answer')).toHaveText(/^No start suggestion/);
  await expect(page.getByTestId('departure-shift')).toHaveValue('-15');

  const timed = page.getByTestId('timed-hazards').getByRole('button').first();
  await timed.click();
  await expect(timed).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('hazard-list').getByRole('button', { pressed: true })).toBeVisible();

  await forecast.getByText('Models, gaps and source').click();
  await expect(page.getByTestId('forecast-models')).toContainText('ICON-CH2-EPS 21 of 21 runs');
  await expect(page.getByTestId('forecast-gaps')).toContainText('Not checked · ICON-CH1-EPS');

  await page.screenshot({ path: testInfo.outputPath(`forecast-${testInfo.project.name}.png`) });
});
