import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { mapCorridor } from '@wander/offline';
import { exampleTour } from '@wander/contracts/fixtures';
import { tourFromItinerary, type Itinerary } from '@wander/planning';
import { signIn } from './support.ts';

// The chain from the delivery board: plan → check on the map → save for offline use → open the saved copy.
// The API is stubbed: one alternative, the shared example as the built tour, a recorded start verdict.
const verdict = readFileSync(new URL('./forecast/start0.json', import.meta.url), 'utf8');
const tour = {
  ...exampleTour,
  id: 'plan-e2e-1',
  title: 'Zermatt → Schwarzsee über Furi, Hermetje und die Aussichtspunkte (Variante A)',
  stages: exampleTour.stages.map((stage, index) => index === 0
    ? { ...stage, name: 'Zermatt Bahnhof → Furi über die Aussichtspunkte oberhalb des Tals' }
    : stage),
};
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
    days: field(1),
    groupSize: field(1, 'angenommen'),
    children: field(false, 'angenommen'),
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
  itineraries: [
    {
      id: 'alt-1',
      label: 'Variante A',
      title: 'Zermatt → Schwarzsee',
      summary: '',
      days: [
        {
          day: 1,
          date: '2026-12-05',
          startName: 'Zermatt',
          endName: 'Schwarzsee',
          waypoints: [{ name: 'Zermatt', lon: 7.749, lat: 46.021 }, { name: 'Schwarzsee', lon: 7.721, lat: 45.998 }],
          overnight: { type: 'none', name: '' },
          coordinates: [
            [7.749, 46.021, 1608],
            [7.721, 45.998, 2583],
          ],
          stats: { distanceKm: 6.8, ascentM: 983, descentM: 8, durationMin: 185, minElevationM: 1608, maxElevationM: 2583 },
        },
      ],
      totals: { days: 1, distanceKm: 6.8, ascentM: 983, descentM: 8, durationMin: 185, maxElevationM: 2583 },
      failedDays: [],
      matches: ['Schwarzsee liegt am Weg (40 m)'],
      misses: [],
    },
  ],
  warnings: [],
  assumptions: [],
  places: [{ name: 'Schwarzsee', lon: 7.721, lat: 45.998 }],
  start: { name: 'Zermatt', lon: 7.749, lat: 46.021 },
  evidence: { status: 'ok', sources: [] },
  notes: [],
  planner: { kind: 'agent', model: 'gemini-test', geminiCalls: 4, toolCalls: 6, routerCalls: 2, durationMs: 21000 },
};

function responseGate() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  return { ready, release };
}

test('a planned variant opens on the map, is saved for offline use and reopens from the library', async ({ page }) => {
  test.skip(test.info().project.name === 'phone-no-webgl', 'This flow checks the live map controls.');
  const mobile = test.info().project.name === 'phone-dark';
  await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 940, height: 720 });
  await signIn(page);
  await page.route('**/api/planning/plan', (route) =>
    route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'progress', step: 'routing' })}\n${JSON.stringify({ type: 'result', plan })}\n` }),
  );
  let built: unknown;
  await page.route('**/api/planning/tour', (route) => {
    built = route.request().postDataJSON();
    return route.fulfill({ json: { tour, trip: { days: 1, groupSize: 1, children: false } } });
  });
  const forecastReady = responseGate();
  await page.route('**/api/forecast/start', async (route) => {
    await forecastReady.ready;
    return route.fulfill({ contentType: 'application/json', body: verdict });
  });
  const corridor = mapCorridor(tour)!;
  const downloadReady = responseGate();
  await page.route('**/api/maps/offline-plan', async (route) => {
    await downloadReady.ready;
    return route.fulfill({ json: {
      ...corridor, format: 'raster', maxBytes: 5_000_000,
      permission: { providerId: 'fixture', providerName: 'Fixture', attribution: 'Synthetic test tile', license: 'CC0', offlineUse: 'permitted', termsUrl: null },
    } });
  });
  const tile = readFileSync(new URL('../public/icons/icon-192.png', import.meta.url));
  await page.route('**/api/maps/base/**', (route) => route.fulfill({ contentType: 'image/png', body: tile }));


  await page.goto('/#plan');
  await expect(page.getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Tour request').fill('Tageswanderung von Zermatt zum Schwarzsee');
  await page.getByRole('button', { name: 'Plan route' }).click();
  await expect(page.getByRole('list', { name: 'Measured options' })).toContainText('6.8 km');

  await page.getByRole('button', { name: 'Check on the map' }).click();
  await expect(page).toHaveURL(/#karte\/plan-e2e-1$/);
  expect(built).toMatchObject({ itineraryId: 'alt-1' });
  await expect(page.getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.tour-header h1')).toHaveText(tour.title);
  await expect(page.getByTestId('forecast-answer')).toHaveText('Loading start check …');
  await expect(page.getByTestId('forecast-answer').locator('.loading-indicator')).toBeVisible();
  forecastReady.release();

  const download = page.getByRole('button', { name: 'Offline download', exact: true });
  const expand = page.getByRole('button', { name: 'Expand tour actions' });
  if (mobile) {
    await expect(download).toBeHidden();
    await expect(page.locator('.tour-when')).toBeVisible();
    await expand.tap();
    await expect(download).toBeVisible();
    const tools = page.getByRole('group', { name: 'Map tools' });
    const header = (await page.locator('.tour-header').boundingBox())!;
    const sheet = (await page.getByTestId('sheet').boundingBox())!;
    const expected = ['Map layer', '3D', 'Slope', 'Show current location', 'Centre route'];
    let previousRight = 0;
    for (const label of expected) {
      const control = tools.getByRole('button', { name: label, exact: true });
      await expect(control).toBeInViewport({ ratio: 1 });
      const bounds = (await control.boundingBox())!;
      expect(bounds.y).toBeGreaterThan(header.y + header.height);
      expect(bounds.y + bounds.height).toBeLessThan(sheet.y);
      expect(bounds.x).toBeGreaterThanOrEqual(previousRight);
      previousRight = bounds.x + bounds.width;
    }
    const info = page.locator('.maplibregl-compact .maplibregl-ctrl-attrib-button');
    await expect(info).toBeVisible();
    const infoBounds = (await info.boundingBox())!;
    expect(Math.abs(infoBounds.x + infoBounds.width - previousRight)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Collapse tour actions' }).tap();
    await expect(download).toBeHidden();
    await expand.tap();
  } else {
    const header = page.locator('.tour-header');
    const inspector = page.locator('.inspector');
    const tools = page.getByRole('group', { name: 'Map tools' });
    await expect(download).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Centre route' })).toBeVisible();
    const [title, stage, toolbar, profile] = await Promise.all([
      header.boundingBox(), inspector.boundingBox(), tools.boundingBox(), page.locator('.profile-card').boundingBox(),
    ]);
    expect(stage!.x).toBe(title!.x);
    expect(title!.width).toBeGreaterThan(stage!.width);
    const heading = header.getByRole('heading', { level: 1 });
    await expect(heading).toHaveAttribute('title', tour.title);
    expect(await heading.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await expect(inspector.getByRole('heading', { level: 2 })).toHaveAttribute('title', tour.stages[0]!.name);
    expect(stage!.y).toBeGreaterThan(title!.y + title!.height);
    expect(toolbar!.x).toBeGreaterThan(title!.x + title!.width);
    expect(toolbar!.y).toBe(title!.y);
    expect(toolbar!.x + toolbar!.width).toBeCloseTo(profile!.x + profile!.width, 0);
  }

  await download.click();
  const notices = page.locator('.action-toasts');
  await expect(notices.getByRole('status')).toHaveText('Loading offline map …');
  await page.getByRole('link', { name: 'My tours' }).click();
  await expect(notices.getByRole('status')).toHaveText('Loading offline map …');
  downloadReady.release();
  await expect(notices.getByRole('status')).toHaveText('Download complete');
  await expect(notices.getByRole('status')).toHaveCount(0, { timeout: 3000 });
  await page.goto('/#karte/plan-e2e-1');
  if (mobile && await expand.isVisible()) await expand.tap();
  const saved = page.locator('.tour-header').getByTestId('saved-offline');
  await expect(saved).toHaveText('Downloaded');
  await expect(saved).toHaveClass(/\bbadge\b/);

  // Reload: the planned tour is still on the map and still known as saved.
  await page.reload();
  if (mobile) await expand.tap();
  await expect(page.getByTestId('saved-offline')).toBeVisible();

  await page.getByRole('link', { name: 'My tours' }).click();
  await expect(page.locator('.offline-app')).toContainText(tour.title);
  await page.goto('/#/tour/plan-e2e-1');
  await expect(page.getByTestId('tour')).toContainText('Saved copy');
});

// Two days: the itinerary is shown day by day, opens as a two-stage tour and the group travels beside it.
const dayStage = (day: number, from: [string, number, number, number], to: [string, number, number, number], night: { type: string; name: string; note?: string }) => ({
  day,
  date: `2026-12-0${4 + day}`,
  startName: from[0],
  endName: to[0],
  waypoints: [{ name: from[0], lon: from[1], lat: from[2] }, { name: to[0], lon: to[1], lat: to[2] }],
  overnight: night,
  coordinates: [
    [from[1], from[2], from[3]],
    [to[1], to[2], to[3]],
  ],
  stats: { distanceKm: day === 1 ? 4.2 : 3.1, ascentM: day === 1 ? 260 : 720, descentM: 12, durationMin: day === 1 ? 80 : 150, minElevationM: from[3], maxElevationM: to[3] },
});
const twoDayPlan = {
  ...plan,
  intent: { ...plan.intent, days: field(2), groupSize: field(4), children: field(false, 'angenommen') },
  alternatives: [],
  itineraries: [
    {
      id: 'it-1',
      label: 'Variante A',
      title: 'Zwei Tage ab Zermatt',
      summary: 'Über Furi zum Schwarzsee.',
      days: [
        dayStage(1, ['Zermatt', 7.749, 46.021, 1608], ['Furi', 7.735, 46.003, 1864], { type: 'hotel', name: 'Gasthaus Furi', note: 'Reservierung für 4 Personen nötig' }),
        dayStage(2, ['Furi', 7.735, 46.003, 1864], ['Schwarzsee', 7.721, 45.998, 2583], { type: 'none', name: '' }),
      ],
      totals: { days: 2, distanceKm: 7.3, ascentM: 980, descentM: 24, durationMin: 230, maxElevationM: 2583 },
      failedDays: [],
      matches: ['2 Tage wie gewünscht'],
      misses: [],
    },
  ],
  warnings: [{ severity: 'caution', title: 'Unterkunft nicht geprüft', text: 'Öffnung und freie Plätze vor Ort klären.' }],
  assumptions: ['Trittsichere Erwachsene'],
};

// The built tour comes from the shared builder, so it is what the API would answer.
const twoDayTour = tourFromItinerary(twoDayPlan.itineraries[0] as unknown as Itinerary, {
  id: 'plan-e2e-2',
  title: 'Zwei Tage ab Zermatt (Variante A)',
  timeZone: 'Europe/Zurich',
  departuresMs: [Date.parse('2026-10-10T06:00:00Z'), Date.parse('2026-10-11T06:00:00Z')],
  generatedAtMs: Date.parse('2026-10-09T18:00:00Z'),
  router: { id: 'brouter-hiking-mountain', name: 'BRouter (hiking-mountain)' },
});

test('a two-day plan lists each day with its overnight and opens as a two-stage tour', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-light', 'One run is enough: the planner map needs WebGL.');
  await signIn(page);
  let sent: { trip?: unknown } | undefined;
  await page.route('**/api/planning/plan', (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({
      contentType: 'application/x-ndjson',
      body: [
        { type: 'progress', step: 'agent', detail: 'Suche Ort: Zermatt' },
        { type: 'progress', step: 'agent', detail: 'Prüfe Route: Tag 1' },
        { type: 'result', plan: twoDayPlan },
      ].map((line) => JSON.stringify(line)).join('\n') + '\n',
    });
  });
  let built: unknown;
  await page.route('**/api/planning/tour', (route) => {
    built = route.request().postDataJSON();
    return route.fulfill({ json: { tour: twoDayTour, trip: { days: 2, groupSize: 4, children: false } } });
  });
  await page.route('**/api/forecast/start', (route) => route.fulfill({ contentType: 'application/json', body: verdict }));

  await page.goto('/#plan');
  await page.getByLabel('Tour request').fill('Zwei Tage ab Zermatt zu viert');
  await page.getByRole('button', { name: 'Days more' }).click();
  await page.getByRole('button', { name: 'Plan route' }).click();

  const days = page.getByRole('list', { name: /^Days of / });
  await expect(days.getByRole('listitem')).toHaveCount(2);
  expect(sent).toMatchObject({ trip: { days: 2 } });
  await expect(days.getByRole('listitem').first()).toContainText('Zermatt → Furi');
  await expect(days.getByRole('listitem').first()).toContainText(/: Gasthaus Furi/);
  await expect(days.getByRole('listitem').nth(1)).toContainText('Arrival, end of tour');
  await expect(page.getByRole('list', { name: 'Measured options' })).toContainText('7.3');
  await expect(page.getByRole('list', { name: 'Tour notes' })).toContainText('Unterkunft nicht geprüft');
  // Revisions are for day tours; a multi-day plan is changed by planning again.
  await expect(page.getByRole('button', { name: 'Shorter' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Check on the map' }).click();
  await expect(page).toHaveURL(/#karte\/plan-e2e-2$/);
  expect(built).toMatchObject({ itineraryId: 'it-1' });
  const trip = await page.evaluate(() => JSON.parse(localStorage.getItem('wander.planned-trips.v1') ?? '{}'));
  expect(trip['plan-e2e-2']).toEqual({ days: 2, groupSize: 4, children: false, overnights: ['hotel', 'none'], region: 'Zermatt' });

  const switcher = page.locator('.stage-switcher').first();
  await expect(switcher).toContainText(/(Tag|Day) 1: Zermatt → Furi/);
  await expect(switcher).toContainText('Stage 1 of 2');
  await switcher.getByRole('button', { name: 'Next stage' }).click();
  await expect(switcher).toContainText(/(Tag|Day) 2: Furi → Schwarzsee/);
});
