import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { readdir } from 'node:fs/promises';
import { SYNC_SERVER } from '../src/shared/config';
import { firstRun, open, typeAmount, typeTitle } from './helpers';

/** The policy the build writes into index.html, word for word. */
const POLICY = `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' ${SYNC_SERVER}; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`;

/** Fetches a file of the built app by its path relative to the page, outside the page itself. */
function get(page: Page, path: string): Promise<APIResponse> {
  return page.request.get(new URL(path, page.url()).href);
}

/** A PNG's width and height, from its header. */
async function pngSize(response: APIResponse) {
  const body = await response.body();
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  expect(view.getUint32(0)).toBe(0x89504e47); // the PNG signature
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

test('the built manifest installs the app as Budget, from relative addresses', async ({ page }) => {
  await open(page);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('./manifest.webmanifest');
  const response = await get(page, href!);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: 'Budget',
    short_name: 'Budget',
    description: 'A monthly spending bucket that lives on this phone.',
    display: 'standalone',
    start_url: './',
    scope: './',
    id: 'budget-app',
    background_color: '#F5F6F8',
    theme_color: '#F5F6F8',
    lang: 'en',
  });
  expect(manifest).not.toHaveProperty('shortcuts');
  expect(manifest.icons).toEqual([
    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ]);
  for (const icon of manifest.icons as { src: string; sizes: string }[]) {
    const file = await get(page, icon.src);
    expect(file.ok(), icon.src).toBe(true);
    const { width, height } = await pngSize(file);
    expect(`${width}x${height}`, icon.src).toBe(icon.sizes);
  }
});

test('Chrome finds nothing that stops the install', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Installability is a Chromium report; the iPhone installs from Safari\'s Share menu.');
  await firstRun(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  const cdp = await page.context().newCDPSession(page);
  const { errors: manifestErrors } = await cdp.send('Page.getAppManifest');
  expect(manifestErrors).toEqual([]);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Playwright's contexts are incognito, which Chrome reports; nothing else may stand in the way.
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
});

test('the built page carries the policy first, the phone tags, and only relative addresses', async ({ page }) => {
  await open(page);
  const html = await (await get(page, './')).text();
  const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));

  // The policy comes before anything it governs.
  const policy = head.indexOf(`<meta http-equiv="Content-Security-Policy" content="${POLICY}">`);
  expect(policy).toBeGreaterThan(-1);
  expect(policy).toBeLessThan(head.indexOf('<script'));
  expect(policy).toBeLessThan(head.indexOf('<link'));
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', POLICY);

  const meta = (name: string) => page.locator(`meta[name="${name}"]`);
  await expect(meta('viewport')).toHaveAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
  await expect(meta('apple-mobile-web-app-capable')).toHaveAttribute('content', 'yes');
  await expect(meta('mobile-web-app-capable')).toHaveAttribute('content', 'yes');
  await expect(meta('apple-mobile-web-app-title')).toHaveAttribute('content', 'Budget');
  await expect(meta('apple-mobile-web-app-status-bar-style')).toHaveAttribute('content', 'default');
  await expect(page.locator('meta[name="theme-color"][media="(prefers-color-scheme: light)"]')).toHaveAttribute('content', '#F5F6F8');
  await expect(page.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')).toHaveAttribute('content', '#0B1220');

  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(touchIcon).toBe('./apple-touch-icon-180x180.png');
  expect(await pngSize(await get(page, touchIcon!))).toEqual({ width: 180, height: 180 });
  for (const href of await page.locator('link[rel="icon"]').evaluateAll((els) => els.map((el) => el.getAttribute('href')!))) {
    expect((await get(page, href)).ok(), href).toBe(true);
  }

  // No inline script or style, and every address relative, so the app works under any sub-path.
  expect(head).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  expect(html).not.toMatch(/<style[\s>]/);
  const addresses = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]!);
  expect(addresses.length).toBeGreaterThan(0);
  for (const address of addresses) expect(address, address).toMatch(/^\.\/[^/]/);
});

test('the service worker precaches every built file and falls back to the app shell', async ({ page }) => {
  await open(page);
  const sw = await (await get(page, './sw.js')).text();
  const precached = [...sw.matchAll(/\burl:"([^"]+)"/g)].map((m) => m[1]!).sort();
  const built = (await readdir('dist', { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/\\/g, '/').replace(/^dist\//, ''))
    // The service worker and its runtime are the precache's own machinery, not app files.
    .filter((path) => path !== 'sw.js' && !/^workbox-[\w-]+\.js$/.test(path))
    .sort();
  expect(built.length).toBeGreaterThan(10);
  expect(precached).toEqual(built);
  expect(sw).toMatch(/createHandlerBoundToURL\("index\.html"\)/);
  expect(sw).toMatch(/cleanupOutdatedCaches\(\)/);
  // The worker never names another address, so it can neither cache nor fetch one.
  expect(sw).not.toMatch(/https?:\/\//);
});

test('first run asks once for persistent storage and never waits for the answer', async ({ page }) => {
  // A persist() that never answers: if anything waited on it, Start or the next save would hang.
  await page.addInitScript(() => {
    const w = window as unknown as { persistCalls: number };
    w.persistCalls = 0;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => false,
        persist: () => {
          w.persistCalls += 1;
          return new Promise<boolean>(() => undefined);
        },
      },
    });
  });
  const calls = () => page.evaluate(() => (window as unknown as { persistCalls: number }).persistCalls);
  await open(page);
  expect(await calls()).toBe(0);
  await page.getByLabel('Monthly bucket').fill('1800');
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect.poll(calls).toBe(1);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '5');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,795.00');
  expect(await calls()).toBe(1);

  // A later start does not ask again; the storage line still reads the browser's answer. The reload
  // waits until the sheet has left the address: a reload on `#/?sheet=add` opens the sheet again.
  await expect(page.getByRole('dialog', { name: 'Add expense' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/sheet=/);
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,795.00');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(page.locator('main.backup').getByText('Storage not protected', { exact: true })).toBeVisible();
  expect(await calls()).toBe(0);
});

test('first run finishes when persist() refuses or the browser has no Storage API', async ({ browser }) => {
  for (const kind of ['rejects', 'no persist', 'no storage'] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((k) => {
      const value = k === 'no storage' ? undefined
        : k === 'no persist' ? { persisted: async () => false }
        : { persisted: async () => false, persist: () => Promise.reject(new DOMException('Refused', 'NotAllowedError')) };
      Object.defineProperty(navigator, 'storage', { configurable: true, value });
    }, kind);
    await firstRun(page);
    await expect(page.getByTestId('left-figure'), kind).toHaveText('$1,800.00');
    expect(errors, kind).toEqual([]);
    await context.close();
  }
});
