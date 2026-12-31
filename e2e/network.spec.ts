import { expect, test } from '@playwright/test';
import { builtFiles } from './build';
import { fullSession } from './session';

/** The only fragments a request may carry: a bare route, which names a screen and holds no data. */
const ROUTE_FRAGMENT = /^#\/(history|savings|settings|categories|backup|shared|sharing)?$/;

// What this capture sees differs by engine. Chromium reports the service worker's own requests
// (its precache install) as well as the page's. WebKit reports the page's requests only, so in the
// iphone project nothing the worker fetches is checked here. The worker's code is pinned instead,
// by e2e/worker.spec.ts, and docs/privacy-checks.md gives the manual capture for the phones.
test('the app talks to its own address only, with GETs of its own files that carry nothing', async ({ page, context, browserName }) => {
  const requests: { url: string; method: string; body: string | null; from: string }[] = [];
  context.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData(), from: r.serviceWorker() ? 'service worker' : r.resourceType() }));
  const sockets: string[] = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));

  await fullSession(page, browserName);
  // A reload after the session: the service worker now serves the app, and its requests count too.
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$2,075.00');

  // The exact set of addresses the app may request: its root, and each file of the build.
  const root = new URL('./', page.url());
  const allowed = new Set([root.href, ...(await builtFiles()).map((file) => new URL(file, root).href)]);

  console.log(`${browserName}: ${requests.length} requests${browserName === 'webkit' ? ' (the page\'s only: WebKit does not report the service worker\'s requests)' : ' (the page\'s and the service worker\'s)'}`);
  console.log(requests.map((r) => `  ${r.method} ${r.url} (${r.from})`).join('\n'));
  expect(requests.length).toBeGreaterThan(0);
  expect(sockets).toEqual([]);
  for (const r of requests) {
    const url = new URL(r.url);
    expect(url.origin, r.url).toBe(root.origin);
    expect(r.method, r.url).toBe('GET');
    expect(r.body, r.url).toBeNull();
    // A query string on a request is a failure, whatever it holds; a fragment may only name a screen.
    expect(url.search, r.url).toBe('');
    if (url.hash !== '') expect(url.hash, r.url).toMatch(ROUTE_FRAGMENT);
    // A blob: address is an in-memory file (the download link), never a network request.
    if (url.protocol === 'blob:') continue;
    url.hash = '';
    expect(allowed.has(url.href), `${r.url} is not the app's root or one of its built files`).toBe(true);
  }
});
