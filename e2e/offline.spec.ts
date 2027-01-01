import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { precacheList } from './build';
import { FIXED_NOW, firstRun, typeAmount, typeTitle } from './helpers';

const historyRows = (page: Page) => page.locator('main.history').getByRole('list').getByRole('button');

/** After the first visit has installed the service worker, a reload hands the page to it. */
async function underServiceWorker(page: Page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null)).toBe('activated');
}

/**
 * A cold start: a new copy of the app, opened with nothing in memory, as when the phone opens it
 * from the Home Screen. `address` is relative to the app: `./`, or `./?source=pwa` and
 * `./index.html`, which reach the app shell through the worker's navigation fallback and its
 * precache entry.
 */
async function coldStart(context: BrowserContext, address = './') {
  const page = await context.newPage();
  await page.clock.install({ time: FIXED_NOW });
  await page.goto(address);
  return page;
}

/** The ground token in each scheme, as the body's computed background reports it. */
const GROUND = { light: 'rgb(245, 246, 248)', dark: 'rgb(11, 18, 32)' };

/** Proves the stylesheet applied: the body wears the ground color of the emulated scheme, in both schemes. */
async function stylesApplied(page: Page, label: string) {
  for (const scheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), `${label}, ${scheme}`).toBe(GROUND[scheme]);
  }
}

/** Proves the worker holds every file of the build: `caches.match` finds each address in its precache manifest. */
async function everythingPrecached(page: Page) {
  const list = await precacheList();
  const missing = await page.evaluate(async (addresses) => {
    const found = await Promise.all(addresses.map((a) => caches.match(new URL(a, location.href).href, { ignoreSearch: true })));
    return addresses.filter((_, i) => !found[i]);
  }, list);
  expect(list.length).toBeGreaterThan(10);
  expect(missing, 'precached addresses missing from Cache Storage').toEqual([]);
}

/** Proves the page has no network: a file the service worker does not hold cannot be fetched. */
async function networkIsOff(page: Page) {
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  const outcome = await page.evaluate(() => fetch('./not-precached.txt').then(() => 'reached the server', () => 'failed'));
  expect(outcome).toBe('failed');
}

test('with the network off after one visit, the app starts cold, saves, edits and deletes, and keeps it all', async ({ page, context }) => {
  await firstRun(page);
  await underServiceWorker(page);
  await context.setOffline(true);
  await page.close();

  // The app loads, from the service worker alone.
  let app = await coldStart(context);
  await expect(app.getByTestId('left-figure')).toHaveText('$1,800.00');
  expect(await app.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await networkIsOff(app);
  await stylesApplied(app, 'cold start at ./');
  await everythingPrecached(app);

  // The same from an address the precache does not hold (the navigation fallback answers it) and
  // from index.html itself.
  for (const address of ['./?source=pwa', './index.html']) {
    const other = await coldStart(context, address);
    await expect(other.getByTestId('left-figure'), address).toHaveText('$1,800.00');
    await stylesApplied(other, `cold start at ${address}`);
    await other.close();
  }

  // An expense saves and Home's figures follow.
  await app.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(app, '12.50');
  await typeTitle(app);
  await app.getByRole('button', { name: 'Dining out', exact: true }).click();
  await expect(app.getByTestId('left-figure')).toHaveText('$1,787.50');
  await expect(app.getByTestId('spent-line')).toHaveText('$12.50 spent of $1,800.00');
  await app.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(app, '40');
  await typeTitle(app);
  await app.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(app.getByTestId('left-figure')).toHaveText('$1,747.50');

  // History lists both; an edit and a delete work.
  await app.getByRole('link', { name: 'History' }).click();
  await expect(historyRows(app)).toHaveText([/Groceries/, /Dining out/]);
  await historyRows(app).filter({ hasText: 'Groceries' }).click();
  await app.getByRole('button', { name: 'Backspace' }).click();
  await app.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(app, '25');
  await app.getByRole('button', { name: 'Save changes' }).click();
  await expect(historyRows(app).filter({ hasText: 'Groceries' })).toHaveAccessibleName('Lunch, Groceries, $25.00');
  await historyRows(app).filter({ hasText: 'Dining out' }).click();
  await app.getByRole('button', { name: 'Delete' }).click();
  await expect(historyRows(app)).toHaveCount(1);

  // Savings, Settings and Backup open; a sweep saves.
  await app.getByRole('link', { name: 'Home' }).click();
  await app.getByRole('link', { name: /Savings/ }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Savings' })).toBeVisible();
  await app.getByRole('button', { name: 'Add sweep' }).click();
  await typeAmount(app, '400');
  await app.getByRole('button', { name: 'Save sweep' }).click();
  await expect(app.getByTestId('saved-month')).toHaveText('$400.00');
  await app.getByRole('link', { name: 'Settings' }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(app.getByLabel('Monthly bucket')).toHaveValue('1800');
  await app.getByRole('link', { name: /^Backup/ }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Backup' })).toBeVisible();
  await expect(app.locator('main.backup').getByText('No backup yet')).toBeVisible();

  // Everything is still there after an offline reload, and after another cold start.
  for (const restart of ['reload', 'cold start'] as const) {
    if (restart === 'reload') {
      await app.goto('./#/');
      await app.reload();
    } else {
      await app.close();
      app = await coldStart(context);
    }
    await expect(app.getByTestId('left-figure'), restart).toHaveText('$1,775.00');
    await expect(app.getByTestId('spent-line'), restart).toHaveText('$25.00 spent of $1,800.00');
    await app.getByRole('link', { name: 'History' }).click();
    await expect(historyRows(app), restart).toHaveText([/Groceries/]);
    await expect(historyRows(app), restart).toHaveAccessibleName('Lunch, Groceries, $25.00');
    await app.getByRole('link', { name: 'Home' }).click();
    await app.getByRole('link', { name: /Savings/ }).click();
    await expect(app.getByTestId('saved-all'), restart).toHaveText('$400.00');
    await app.getByRole('link', { name: 'Home' }).click();
  }
  await networkIsOff(app);
});

test('a precache the browser lost is filled again by the next online start, and the app then starts offline', async ({ page, context }) => {
  await firstRun(page);
  await underServiceWorker(page);
  // The browser drops the cache; the worker stays registered. The app is not running at that moment:
  // its start check runs after the page has loaded, so a copy still open here could find the cache
  // gone, begin the repair and reload itself across the test's next step. The icon is on the app's
  // address and runs no app code.
  await page.goto('./icon.svg');
  await page.evaluate(async () => { for (const key of await caches.keys()) await caches.delete(key); });
  expect(await page.evaluate(() => caches.keys())).toEqual([]);

  // One online start repairs it. The app reloads itself once during the repair, so the test waits
  // for no load event, and a check that lands mid-reload counts as not yet.
  await page.goto('./', { waitUntil: 'commit' });
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  const list = await precacheList();
  await expect.poll(() => page.evaluate(async (addresses) => {
    const found = await Promise.all(addresses.map((a) => caches.match(new URL(a, location.href).href, { ignoreSearch: true })));
    return found.every(Boolean);
  }, list).catch(() => false), { timeout: 15_000 }).toBe(true);
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });

  await context.setOffline(true);
  await page.close();
  const app = await coldStart(context);
  await expect(app.getByTestId('left-figure')).toHaveText('$1,800.00');
  await networkIsOff(app);
  await stylesApplied(app, 'cold start after the repair');
  await everythingPrecached(app);
});
