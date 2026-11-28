import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

export const ONLINE = process.env.WANDER_E2E_ONLINE === '1';

/** A moment while every forecast of the shared example is still valid. */
export const WHILE_VALID = new Date('2026-10-09T20:00:00Z');
/** Well after the example's forecasts have expired. */
export const AFTER_EXPIRY = new Date('2026-11-28T12:00:00Z');

/**
 * Opens the example with third-party hosts blocked unless the run is online.
 * The page clock is fixed, because the contract reads evidence as stale once
 * its validity has ended and the example's forecasts expire on 11 October 2026.
 */
/** user-accounts: pages are tested as a signed-in visitor, independent of a running API. */
export async function signIn(page: Page): Promise<void> {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { authenticated: true, user: { id: 'e2e', email: 'e2e@wander.local' }, expiresAt: '2030-01-01T00:00:00Z' } }),
  );
}

export async function openExample(page: Page, { query = '', now = WHILE_VALID }: { query?: string; now?: Date } = {}): Promise<void> {
  if (!ONLINE) {
    await page.route(
      (url) => url.hostname !== 'localhost',
      (route) => /\/(?:ch\.swisstopo\.swissimage|\d+\/\d+\/\d+\.png)(?:\/|$)/.test(new URL(route.request().url()).pathname) &&
        /opentopomap\.org|wmts\.geo\.admin\.ch/.test(new URL(route.request().url()).hostname)
        ? route.fulfill({ path: 'public/icons/icon-192.png', contentType: 'image/png' }) : route.abort(),
    );
  }
  await signIn(page);
  await page.clock.setFixedTime(now);
  await page.goto(`/${query || '?example=shared'}`);
  await expect(page.getByTestId('pin-start')).toBeVisible();
  await expect(page.getByTestId('pin-end')).toBeVisible();
  // The map fits the route once the panels have been measured.
  await settle(page);
}

/** Steps to a stage by its position in the tour and waits for the map to bring it into view. */
export async function goToStage(page: Page, index: number, name: string): Promise<void> {
  for (let i = 0; i < index; i++) await page.getByRole('button', { name: 'Nächste Etappe' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(name);
  await settle(page);
}

/** Waits until the route pins stop moving (camera fit and sheet transition finished). */
export async function settle(page: Page): Promise<void> {
  const read = async () => JSON.stringify([await box(page.getByTestId('pin-start')), await box(page.getByTestId('pin-end'))]);
  await expect
    .poll(
      async () => {
        const before = await read();
        await page.waitForTimeout(250);
        return before === (await read());
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function box(locator: Locator): Promise<Box> {
  const result = await locator.boundingBox();
  if (!result) throw new Error(`No bounding box for ${locator}`);
  return { x: Math.round(result.x), y: Math.round(result.y), width: Math.round(result.width), height: Math.round(result.height) };
}

export const centre = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

export const isCompact = (page: Page) => (page.viewportSize()?.width ?? 0) < 880;

/** The part of the viewport no panel covers. */
export async function freeArea(page: Page): Promise<{ top: number; bottom: number; left: number; right: number }> {
  const viewport = page.viewportSize()!;
  const top = await box(page.locator('.top-bar'));
  if (isCompact(page)) {
    const sheet = await box(page.getByTestId('sheet'));
    return { top: top.y + top.height, bottom: sheet.y, left: 0, right: viewport.width };
  }
  const inspector = await box(page.locator('.inspector'));
  const profile = await box(page.locator('.profile-card'));
  return { top: top.y + top.height, bottom: profile.y, left: inspector.x + inspector.width, right: viewport.width };
}

/** Both ends of the active stage lie in the free part of the map. */
export async function expectRouteVisible(page: Page): Promise<void> {
  const area = await freeArea(page);
  for (const id of ['pin-start', 'pin-end']) {
    const point = centre(await box(page.getByTestId(id)));
    expect(point.x, `${id} x`).toBeGreaterThan(area.left);
    expect(point.x, `${id} x`).toBeLessThan(area.right);
    expect(point.y, `${id} y`).toBeGreaterThan(area.top);
    expect(point.y, `${id} y`).toBeLessThan(area.bottom);
  }
}

/** The fields the linked-exploration scenario names, read from one of the two views. */
const FIELDS = ['distance', 'time', 'elevation', 'temperature', 'wind', 'precipitation', 'freezing-level', 'interval'] as const;

export async function readout(page: Page, view: 'map' | 'profile'): Promise<Record<string, string>> {
  const root = page.getByTestId(`readout-${view}`);
  await expect(root).toBeVisible();
  const out: Record<string, string> = {};
  for (const field of [...FIELDS, 'weather', 'weather-age']) {
    const element = root.locator(`[data-field="${field}"]`);
    if ((await element.count()) > 0) out[field] = ((await element.first().textContent()) ?? '').replace(/\s+/g, ' ').trim();
  }
  return out;
}

/** Map and profile describe the selected place identically; returns that description. */
export async function expectSameReadout(page: Page): Promise<Record<string, string>> {
  const onProfile = await readout(page, 'profile');
  const onMap = await readout(page, 'map');
  expect(onMap).toEqual(onProfile);
  expect(onProfile.distance).toMatch(/^km \d+,\d$/);
  expect(onProfile.time).toMatch(/^\d{2}:\d{2} Uhr/);
  return onProfile;
}

export async function setSheet(page: Page, position: 'collapsed' | 'metrics' | 'detail'): Promise<void> {
  const sheet = page.getByTestId('sheet');
  const order = ['collapsed', 'metrics', 'detail'];
  for (let i = 0; i < 3; i++) {
    const current = (await sheet.getAttribute('data-position'))!;
    if (current === position) break;
    const up = order.indexOf(position) > order.indexOf(current);
    await page.getByRole('button', { name: up ? 'Blatt vergrößern' : 'Blatt verkleinern' }).click();
  }
  await expect(sheet).toHaveAttribute('data-position', position);
  await settle(page);
}

/**
 * Counts screenshot pixels near a colour inside a region. The WebGL canvas
 * cannot be read back directly, so the browser decodes a screenshot instead.
 */
export async function countPixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
  hex: string,
  tolerance = 28,
): Promise<number> {
  const png = (await page.screenshot({ clip, scale: 'css' })).toString('base64');
  return page.evaluate(
    async ({ png, hex, tolerance }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const target = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (
          Math.abs(data[i]! - target[0]!) <= tolerance &&
          Math.abs(data[i + 1]! - target[1]!) <= tolerance &&
          Math.abs(data[i + 2]! - target[2]!) <= tolerance
        )
          count++;
      }
      return count;
    },
    { png, hex, tolerance },
  );
}

export async function attachScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

export async function cssVariable(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
}

/** Colour coverage of the map drawing alone, with markers and callout hidden. */
export async function countMapPixels(page: Page, hex: string, tolerance?: number): Promise<number> {
  const area = await freeArea(page);
  const style = await page.addStyleTag({ content: '.map-overlay { visibility: hidden !important; }' });
  try {
    return await countPixels(page, { x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top }, hex, tolerance);
  } finally {
    await style.evaluate((node) => (node as Element).remove());
  }
}

/** Moves the profile cursor to an exact distance with the keyboard (50 m per arrow, 500 m per page key). */
export async function scrubTo(page: Page, distanceM: number): Promise<void> {
  const cursor = page.getByTestId('profile-cursor');
  await cursor.focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < Math.floor(distanceM / 500); i++) await page.keyboard.press('PageUp');
  for (let i = 0; i < Math.round((distanceM % 500) / 50); i++) await page.keyboard.press('ArrowRight');
}

export async function tap(page: Page, point: { x: number; y: number }): Promise<void> {
  // Phones get a real touch tap, the desktop project a mouse click.
  if (isCompact(page)) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}
