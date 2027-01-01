import { expect, test, type Locator, type Page } from '@playwright/test';
import { FIXED_NOW, firstRun, typeAmount, typeTitle } from './helpers';
import { twoVersions } from './versions';

/** Opens a copy of the app and waits until the service worker controls it. */
async function openCopy(page: Page) {
  await page.clock.install({ time: FIXED_NOW });
  await page.goto('./');
  await expect(page.getByTestId('left-figure')).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null)).toBe('activated');
}

/** Fails when the banner sits over any of these controls: each must be the topmost element at its own center. */
async function expectUncovered(controls: Locator) {
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    const control = controls.nth(i);
    const onTop = await control.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (y < 0 || y > innerHeight) return true; // scrolled out of view: nothing can cover it
      return el.contains(document.elementFromPoint(x, y));
    });
    expect(onTop, await control.evaluate((el) => el.outerHTML.slice(0, 80))).toBe(true);
  }
}

const banner = (page: Page) => page.getByRole('status').filter({ hasText: 'Update ready' });

test('a new version waits behind Update ready, and Reload brings it to every open copy with the data intact', async ({ browser }) => {
  const versions = await twoVersions();
  const context = await browser.newContext({ baseURL: versions.url });
  try {
    const page = await context.newPage();
    await firstRun(page);
    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '12.50');
    await typeTitle(page);
    await page.getByRole('button', { name: 'Dining out', exact: true }).click();
    await expect(page.getByTestId('left-figure')).toHaveText('$1,787.50');
    // The saved sheet has left the address before the reload (a cold load would drop it anyway).
    await expect(page).not.toHaveURL(/sheet=/);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null)).toBe('activated');
    const other = await context.newPage();
    await openCopy(other);

    // The host now serves the second version. Opening the app looks for it: a reload here, a
    // launch from the Home Screen on the phone.
    versions.release();
    await page.reload();
    await expect(banner(page)).toBeVisible();
    await expect(banner(other)).toBeVisible();
    await expect(banner(page).getByRole('button', { name: 'Reload' })).toBeVisible();
    // Until Reload, the first version keeps running, and the banner covers nothing.
    await expect(page.locator('meta[name="version"]')).toHaveCount(0);
    await expectUncovered(page.getByRole('navigation', { name: 'Main' }).locator('a, button'));
    await page.getByRole('button', { name: 'Add expense' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add expense' });
    await sheet.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
    await expectUncovered(sheet.getByRole('button'));
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);

    // The other copy has an expense half typed when this copy's Reload is tapped.
    await other.getByRole('button', { name: 'Add expense' }).click();
    const otherSheet = other.getByRole('dialog', { name: 'Add expense' });
    await typeAmount(other, '12.5');
    await typeTitle(other, 'Coffee');
    await expect(otherSheet.getByTestId('sheet-amount')).toHaveText('$12.5');

    await banner(page).getByRole('button', { name: 'Reload' }).click();
    // This copy reloads at once. The other keeps its sheet and what was typed, on the first version...
    await expect(page.locator('meta[name="version"]')).toHaveAttribute('content', 'second');
    await expect(otherSheet.getByTestId('sheet-amount')).toHaveText('$12.5');
    await expect(otherSheet.getByLabel('Title')).toHaveValue('Coffee');
    await expect(other.locator('meta[name="version"]')).toHaveCount(0);
    // ...until the sheet closes, here by saving the entry; then it reloads, with the entry kept.
    await otherSheet.getByRole('button', { name: 'Dining out', exact: true }).click();
    for (const copy of [page, other]) {
      await expect(copy.locator('meta[name="version"]')).toHaveAttribute('content', 'second');
      await expect(copy.getByTestId('left-figure')).toHaveText('$1,775.00');
      await expect(copy.getByTestId('spent-line')).toHaveText('$25.00 spent of $1,800.00');
      await expect(banner(copy)).toHaveCount(0);
    }
    expect(await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return { waiting: registration?.waiting ?? null, active: registration?.active?.state };
    })).toEqual({ waiting: null, active: 'activated' });
  } finally {
    await context.close();
    await versions.close();
  }
});
