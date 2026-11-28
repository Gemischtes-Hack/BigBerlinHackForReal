import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { exampleTour } from '@wander/contracts/fixtures';
import { signIn } from './support.ts';

// The chain from the delivery board: plan → check on the map → save for offline use → open the saved copy.
// The API is stubbed: one alternative, the shared example as the built tour, a recorded start verdict.
const verdict = readFileSync(new URL('./forecast/start0.json', import.meta.url), 'utf8');
const tour = { ...exampleTour, id: 'plan-e2e-1', title: 'Zermatt → Schwarzsee (Variante A)' };
const field = <T,>(value: T, source = 'explicit') => ({ value, source });
const plan = {
  revision: 1,
  intent: {
    region: field('Zermatt'),
    date: field('2026-12-05', 'angenommen'),
    lengthKm: field(7, 'angenommen'),
    ascentM: field(900, 'angenommen'),
    loop: field(false),
    transport: field('egal', 'angenommen'),
    dog: field(false, 'angenommen'),
    destinations: field(['Schwarzsee']),
  },
  intentSource: 'gemini',
  alternatives: [
    {
      id: 'alt-1',
      label: 'Variante A',
      coordinates: [
        [7.749, 46.021, 1608],
        [7.721, 45.998, 2583],
      ],
      measures: { distanceKm: 6.8, ascentM: 983, descentM: 8, durationMin: 185 },
      visits: [],
      matches: ['Schwarzsee liegt am Weg (40 m)'],
      misses: [],
    },
  ],
  places: [{ name: 'Schwarzsee', lon: 7.721, lat: 45.998 }],
  start: { name: 'Zermatt', lon: 7.749, lat: 46.021 },
  evidence: { status: 'ok', sources: [] },
  notes: [],
};

test('a planned variant opens on the map, is saved for offline use and reopens from the library', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-light', 'One run is enough: the planner map needs WebGL.');
  await signIn(page);
  await page.route('**/api/planning/plan', (route) =>
    route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'progress', step: 'routing' })}\n${JSON.stringify({ type: 'result', plan })}\n` }),
  );
  let built: unknown;
  await page.route('**/api/planning/tour', (route) => {
    built = route.request().postDataJSON();
    return route.fulfill({ json: { tour } });
  });
  await page.route('**/api/forecast/start', (route) => route.fulfill({ contentType: 'application/json', body: verdict }));

  await page.goto('/#plan');
  await expect(page.getByRole('link', { name: 'Planen' })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Tourwunsch').fill('Tageswanderung von Zermatt zum Schwarzsee');
  await page.getByRole('button', { name: 'Route planen' }).click();
  await expect(page.getByRole('list', { name: 'Gemessene Varianten' })).toContainText('6,8 km');

  await page.getByRole('button', { name: 'Auf der Karte prüfen' }).click();
  await expect(page).toHaveURL(/#karte\/plan-e2e-1$/);
  expect(built).toMatchObject({ alternativeId: 'alt-1' });
  await expect(page.getByRole('link', { name: 'Karte' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.tour-header h1')).toHaveText('Zermatt → Schwarzsee (Variante A)');
  await expect(page.getByTestId('forecast-answer')).toBeVisible();

  await page.getByRole('button', { name: 'Offline speichern' }).click();
  const saved = page.getByTestId('saved-offline');
  await expect(saved).toHaveText('Offline gespeichert');

  // Reload: the planned tour is still on the map and still known as saved.
  await page.reload();
  await expect(page.getByTestId('saved-offline')).toBeVisible();

  await page.getByRole('link', { name: 'Meine Touren' }).click();
  await expect(page.locator('.offline-app')).toContainText('Zermatt → Schwarzsee (Variante A)');
  await page.goto('/#/tour/plan-e2e-1');
  await expect(page.getByTestId('tour')).toContainText('Gespeicherte Kopie');
});
