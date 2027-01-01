import { expect, test, type Page } from '@playwright/test';
import { firstRun, typeAmount, typeTitle } from './helpers';

// Android can pause a background tab at any moment. One paused part way through reading the store keeps
// its transaction open, and every save in the copy on screen waits behind it (about 20 s on the Pixel,
// 2026-12-30). So a copy in the background opens no transaction, and re-reads when it is shown again.
async function setVisibility(page: Page, state: 'hidden' | 'visible') {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

async function secondCopy(page: Page) {
  const other = await page.context().newPage();
  await other.goto('./');
  await expect(other.getByTestId('left-figure')).toBeVisible();
  return other;
}

async function addExpense(page: Page, amount: string) {
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, amount);
  await typeTitle(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('a copy in the background leaves the store alone, and catches up when it is shown', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries']);
  const app = await secondCopy(page);
  await page.evaluate(() => {
    const w = window as unknown as { opened: number; heard: number };
    w.opened = 0;
    w.heard = 0;
    new BroadcastChannel('budget-app').addEventListener('message', () => { w.heard += 1; });
    const open = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
      w.opened += 1;
      return open.apply(this, args);
    };
  });
  const counts = () => page.evaluate(() => {
    const { opened, heard } = window as unknown as { opened: number; heard: number };
    return { opened, heard };
  });
  await setVisibility(page, 'hidden');
  await addExpense(app, '5');
  await addExpense(app, '7');
  await expect.poll(async () => (await counts()).heard).toBe(2);
  await page.waitForTimeout(200);
  expect((await counts()).opened).toBe(0);

  await setVisibility(page, 'visible');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,788.00');
  // One re-read covers both saves.
  expect((await counts()).opened).toBe(1);
  await app.close();
});

test('a save does not wait for a background copy that the phone paused', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The paused copy stands in for Android.');
  await firstRun(page, '1800', ['Groceries']);
  const app = await secondCopy(page);
  await setVisibility(page, 'hidden');
  // The pause: the first read this copy opens stops its thread for 6 s, with the transaction open.
  await page.evaluate(() => {
    const open = IDBDatabase.prototype.transaction;
    let paused = false;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
      const tx = open.apply(this, args);
      if (!paused) {
        paused = true;
        queueMicrotask(() => { const end = Date.now() + 6000; while (Date.now() < end); });
      }
      return tx;
    };
  });
  await addExpense(app, '5');
  const start = Date.now();
  await addExpense(app, '7');
  expect(Date.now() - start).toBeLessThan(3000);
  await expect(app.getByTestId('left-figure')).toHaveText('$1,788.00');
  await app.close();
});
