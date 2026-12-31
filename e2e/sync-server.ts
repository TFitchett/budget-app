import type { BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { handle, type Env } from '../server/worker';
import { SYNC_SERVER } from '../src/shared/config';
import { testDatabase } from '../tests/server/d1';

/** The sync server's own code, answering at its real address, so the build under test is the one that ships. */
export function syncServer() {
  let env: Env = { DB: testDatabase(), ALLOWED_ORIGIN: 'http://localhost:4317', VAPID_SUBJECT: '' };
  const state = { online: true, requests: [] as { path: string; body: string }[] };
  return {
    state,
    empty: () => { env = { ...env, DB: testDatabase() }; },
    /** Claims the server as a request with this header would. */
    claim: (authorization: string) => handle(new Request(`${SYNC_SERVER}/pair`, { method: 'POST', headers: { authorization }, body: '{}' }), env, { waitUntil: () => undefined }),
    async attach(context: BrowserContext) {
      await context.route(`${SYNC_SERVER}/**`, async (route) => {
        if (!state.online) return route.abort('internetdisconnected');
        const r = route.request();
        const url = new URL(r.url());
        if (r.method() === 'POST') state.requests.push({ path: url.pathname, body: r.postData() ?? '' });
        const answer = await handle(new Request(r.url(), { method: r.method(), headers: r.headers(), body: r.method() === 'POST' ? r.postData() ?? '' : undefined }), env, { waitUntil: () => undefined });
        return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers as unknown as Iterable<[string, string]>), body: await answer.text() });
      });
    },
  };
}

export const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
export async function openSharing(page: Page) {
  await tab(page, 'Settings');
  await page.getByRole('link', { name: /^Shared expenses/ }).click();
}
/** Makes the code on `page` and returns it. Leaves the app on Shared expenses. */
export async function createPair(page: Page, me = 'Alex', other = 'Sam'): Promise<string> {
  await openSharing(page);
  await page.getByLabel('Your name').fill(me);
  await page.getByLabel('The other person\'s name').fill(other);
  await page.getByRole('button', { name: 'Create a pairing code' }).click();
  await page.getByRole('button', { name: 'Show pairing code' }).click();
  return (await page.getByTestId('code').textContent())!;
}
export async function joinPair(page: Page, code: string, me = 'Sam') {
  await openSharing(page);
  await page.getByLabel('Pairing code').fill(code);
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.getByRole('button', { name: me, exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Sharing with/ })).toBeVisible();
}
/**
 * Brings the app back to the front, which is when a phone looks for news, and again for the next few
 * seconds: the other phone shows its own change before the server has it, so one look can be too early.
 */
export const refresh = (page: Page) => page.evaluate(() => {
  const look = () => { document.dispatchEvent(new Event('visibilitychange')); };
  look();
  for (let i = 1; i <= 8; i++) setTimeout(look, i * 400);
});
