import { expect, test } from '@playwright/test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { GearResult, MealsResult, TourSupplyResults } from '@wander/supplies';
import { signIn } from './support.ts';

// trip-supplies: profile, "Mein Gear" and the TripSupplies Probelauf against a stubbed API.
const gearResult = {
  lines: [
    {
      id: 'regenjacke', name: 'Regenjacke (wasserdicht)', category: 'Kleidung', why: 'Wetter.', optional: false, query: 'q', keywords: [], from: 'regel',
      owned: { id: 'g1', name: 'Vaude Regenjacke', category: 'Kleidung', weightG: 420 },
    },
    {
      id: 'huettenschlafsack', name: 'Hüttenschlafsack', category: 'Schlafen', why: 'Pflicht.', optional: false, query: 'q', keywords: [], from: 'regel', owned: null,
      research: {
        status: 'ok',
        searchedAt: '2026-11-28T10:00:00Z',
        picks: [
          { tier: 'Budget', product: 'Reise- und Hüttenschlafsack', brand: 'Cocoon', priceEur: 27, sourceUrl: 'https://shop.example/cocoon', sourceTitle: 'Test', why: 'Günstig.' },
          { tier: 'Premium', product: 'Silk Liner', brand: 'Sea to Summit', priceEur: null, sourceUrl: 'https://test.example/liner', sourceTitle: 'Test', why: 'Leicht.' },
        ],
      },
    },
    { id: 'ohrstoepsel', name: 'Ohrstöpsel', category: 'Schlafen', why: 'Lager sind laut.', optional: true, query: 'q', keywords: [], from: 'regel', owned: null, research: { status: 'nicht-recherchiert', picks: [], reason: 'Pro Lauf werden höchstens 8 fehlende Teile recherchiert.' } },
  ],
  aiAvailable: true,
  searchAvailable: true,
  notes: ['Preise stammen aus den verlinkten Quellen.'],
  cost: { geminiCalls: 2, inputTokens: 1, outputTokens: 1, tavilySearches: 1, cachedSearches: 0, ms: 1200 },
};

test('profile page saves answers and gear, checks gear for the sample trip and asks for body data before meals', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-light', 'One run is enough: the page has no map.');
  await signIn(page);
  let doc = { profile: { diet: 'vegan' } as Record<string, unknown>, gear: [{ id: 'g1', name: 'Vaude Regenjacke', category: 'Kleidung', weightG: 420 }] };
  await page.route('**/api/profile', async (route) => {
    if (route.request().method() === 'PUT') doc = { ...doc, profile: route.request().postDataJSON().profile };
    await route.fulfill({ json: doc });
  });
  await page.route('**/api/gear', async (route) => {
    const gear = route.request().postDataJSON().gear.map((g: { id: string }, i: number) => ({ ...g, id: g.id.startsWith('neu-') ? `s${i}` : g.id }));
    doc = { ...doc, gear };
    await route.fulfill({ json: { gear } });
  });
  await page.route('**/api/supplies/gear', (route) =>
    route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'progress', step: 'Ausrüstung bestimmen' })}\n${JSON.stringify({ type: 'result', result: gearResult })}\n` }),
  );

  await page.goto('/#profil');
  await expect(page.getByRole('heading', { name: 'Profil & Gear', level: 1 })).toBeVisible();
  await expect(page.locator('.shell-nav a[aria-current="page"]')).toHaveCount(0);

  // Questionnaire
  await expect(page.getByRole('radio', { name: 'Vegan' })).toBeChecked();
  await page.getByRole('radio', { name: /Fortgeschritten/ }).check({ force: true });
  await page.getByLabel('Körpergewicht').fill('68');
  await page.getByRole('button', { name: 'Profil speichern' }).click();
  await expect(page.getByText('Gespeichert.', { exact: true })).toBeVisible();
  expect(doc.profile).toEqual({ diet: 'vegan', experience: 'intermediate', weightKg: 68 });

  // Mein Gear: add, then delete
  await page.getByLabel('Was').fill('Hüttenschlafsack Seide');
  await page.getByLabel('Kategorie').selectOption('Schlafen');
  await page.getByLabel('Gewicht', { exact: true }).fill('130');
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByText('0,55 kg')).toBeVisible();
  await page.getByRole('button', { name: 'Hüttenschlafsack Seide löschen' }).click();
  await expect(page.getByText('Hüttenschlafsack Seide')).toHaveCount(0);

  // Probelauf: gear tiers with sources, owned item ticked
  await page.getByRole('button', { name: 'Ausrüstung prüfen' }).click();
  const tiers = page.getByRole('list', { name: 'Produktvorschläge für Hüttenschlafsack' });
  await expect(tiers.getByRole('listitem')).toHaveCount(2);
  await expect(tiers).toContainText('27,00 €');
  await expect(tiers).toContainText('Preis nicht gefunden');
  await expect(tiers.getByRole('link', { name: /shop\.example/ })).toHaveAttribute('href', 'https://shop.example/cocoon');
  await expect(page.getByText('dein Vaude Regenjacke')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ebenfalls sinnvoll' })).toBeVisible();

  // Meals need weight and height: height is missing
  await page.getByRole('tab', { name: 'Verpflegung' }).click();
  await expect(page.getByText('Für den Energiebedarf fehlen im Profil: Körpergröße.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Profil ergänzen' })).toHaveAttribute('href', '#profil');
});

test('the account menu links to Profil & Gear', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop-light', 'Menu is the same on every project.');
  await signIn(page);
  await page.route('**/api/profile', (route) => route.fulfill({ json: { profile: {}, gear: [] } }));
  // The offline library needs no API, so the menu is tested from there.
  await page.goto('/#/');
  await page.locator('.shell-account summary').click();
  await page.getByRole('menuitem', { name: 'Profil & Gear' }).click();
  await expect(page).toHaveURL(/#profil$/);
  await expect(page.getByRole('heading', { name: 'Profil & Gear', level: 1 })).toBeVisible();
});

test('saved tour plans reopen from Meine Touren and can be revised with comments', async ({ page }) => {
  const id = 'a3012917-8ed4-4da2-a72a-31cbfb87bf98';
  const tour = { ...exampleTour, id };
  const generatedAt = tour.generatedAt;
  const mealsResult: MealsResult = {
    plan: { strategy: 'Gespeicherter Verpflegungsplan', days: [], shopping: [], fuel: [], notes: [] },
    energy: [], packKg: 5, groupSize: 1, assumptions: [], balance: [], sources: [],
    totals: { carriedWeightG: 0, totalEur: 0, confirmedEur: 0 }, cost: gearResult.cost,
  };
  const stored: TourSupplyResults = { gear: { result: gearResult as GearResult, generatedAt }, meals: { result: mealsResult, generatedAt } };
  const revisions: string[] = [];
  await signIn(page);
  await page.route((url) => url.pathname === '/api/tours', (route) => route.fulfill({
    json: { tours: [{ id, title: tour.title, savedAt: generatedAt }], next: null },
  }));
  await page.route(`**/api/tours/${id}`, (route) => route.fulfill({
    json: { tour, trip: { days: tour.stages.length, groupSize: 1, children: false }, savedAt: generatedAt },
  }));
  await page.route(`**/api/tours/${id}/supplies`, (route) => route.fulfill({ json: stored }));
  await page.route('**/api/profile', (route) => route.fulfill({ json: { profile: {}, gear: [] } }));
  await page.route('**/api/supplies/gear', (route) => {
    revisions.push(route.request().postDataJSON().comment);
    return route.fulfill({ status: 503, json: { error: 'unavailable', message: 'Testweise nicht verfügbar.' } });
  });
  await page.route('**/api/supplies/meals', (route) => {
    revisions.push(route.request().postDataJSON().comment);
    const result = { ...mealsResult, plan: { ...mealsResult.plan, strategy: 'Aktualisierter Verpflegungsplan' } };
    stored.meals = { result, generatedAt };
    return route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify({ type: 'result', result, generatedAt }) + '\n' });
  });

  await page.goto('/#/');
  const open = page.getByRole('button', { name: 'Ausrüstung & Essen' });
  await open.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('dein Vaude Regenjacke')).toBeVisible();
  await dialog.getByLabel('Änderungswunsch für Ausrüstung').fill('Leichtere Regenjacke');
  await dialog.getByRole('button', { name: 'Ausrüstung anpassen' }).click();
  await expect(dialog.getByText('Testweise nicht verfügbar.')).toBeVisible();
  await expect(dialog.getByText('dein Vaude Regenjacke')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Verpflegung' }).click();
  await expect(dialog.getByText('Gespeicherter Verpflegungsplan')).toBeVisible();
  await dialog.getByLabel('Änderungswunsch für Verpflegung').fill('Mehr Haferflocken');
  await dialog.getByRole('button', { name: 'Verpflegung anpassen' }).click();
  await expect(dialog.getByText('Aktualisierter Verpflegungsplan')).toBeVisible();
  await dialog.getByRole('button', { name: 'Schließen' }).click();

  await page.reload();
  await open.click();
  await expect(dialog.getByText('dein Vaude Regenjacke')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Verpflegung' }).click();
  await expect(dialog.getByText('Aktualisierter Verpflegungsplan')).toBeVisible();
  expect(revisions).toEqual(['Leichtere Regenjacke', 'Mehr Haferflocken']);

  await dialog.getByRole('button', { name: 'Schließen' }).click();
  delete stored.meals;
  await page.emulateMedia({ colorScheme: 'dark' });
  await open.click();
  await dialog.getByRole('tab', { name: 'Verpflegung' }).click();
  const profile = dialog.getByRole('link', { name: 'Profil ergänzen' });
  await expect(profile).toBeVisible();
  expect(await profile.evaluate((link) => {
    const { color, backgroundColor } = getComputedStyle(link);
    return color === backgroundColor;
  })).toBe(false);
});
