import { expect, test } from '@playwright/test';
import { firstRun, open, slowWrites, storedCategories, storedSettings } from './helpers';

test('first run collects a bucket and categories, then lands on Home for good', async ({ page }) => {
  await open(page);
  const start = page.getByRole('button', { name: 'Start' });
  await expect(start).toBeDisabled();
  await page.getByLabel('Monthly bucket').fill('1800');
  await expect(start).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await page.getByLabel('Add your own').fill('Coffee');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('checkbox', { name: 'Coffee' })).toBeChecked();
  await start.click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
});

test('a double tap on Start saves one set of categories', async ({ page }) => {
  await open(page);
  await page.getByLabel('Monthly bucket').fill('1800');
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await page.getByRole('checkbox', { name: 'Dining out' }).check();
  // Two clicks in one task, before any re-render can disable the button.
  await page.evaluate(() => {
    const start = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Start');
    if (!start) throw new Error('No Start button');
    start.click();
    start.click();
  });
  await expect(page.getByTestId('left-figure')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('left-figure')).toBeVisible();
  const stored = await page.evaluate(() => new Promise<number>((resolve, reject) => {
    const req = indexedDB.open('budget-app');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const count = db.transaction('categories', 'readonly').objectStore('categories').count();
      count.onsuccess = () => { db.close(); resolve(count.result); };
      count.onerror = () => { db.close(); reject(count.error); };
    };
  }));
  expect(stored).toBe(2);
});

test('helper sets up three categories', async ({ page }) => {
  await firstRun(page);
  await expect(page.getByRole('heading', { name: 'March 2027' })).toBeVisible();
});

test('first run names a bucket that is not an amount above zero, or is past the cap', async ({ page }) => {
  await open(page);
  const bucket = page.getByLabel('Monthly bucket');
  await bucket.fill('abc');
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
  await bucket.fill('0');
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
  await bucket.fill('100000');
  await expect(page.getByText('Enter an amount up to $99,999.99.')).toBeVisible();
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toHaveCount(0);
  await expect(bucket).toHaveAttribute('aria-invalid', 'true');
  await bucket.fill('99999.99');
  await expect(page.getByText(/Enter an amount/)).toHaveCount(0);
});

test('two copies that both tap Start: the second lands on the first one’s setup and says so', async ({ page }) => {
  await open(page);
  const b = await page.context().newPage(); // a second copy of the app on the same storage
  await b.goto('./');
  await page.getByLabel('Monthly bucket').fill('1800');
  for (const name of ['Groceries', 'Dining out']) await page.getByRole('checkbox', { name }).check();
  await b.getByLabel('Monthly bucket').fill('900');
  await b.getByRole('checkbox', { name: 'Transport' }).check();

  // A's setup lands in the store at once; B hears of it only when A's write reports back, 3 s later.
  await slowWrites(page, 3000);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect.poll(async () => (await storedSettings(b))?.setupDone ?? false).toBe(true);
  await expect(b.getByRole('button', { name: 'Start' })).toBeVisible();
  await b.getByRole('button', { name: 'Start' }).click();

  // B's setup is refused: B shows A's budget, and says why.
  await expect(b.getByRole('status')).toHaveText('This budget was already set up in another window.');
  await expect(b.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00', { timeout: 15_000 });
  expect((await storedCategories(page)).map((c) => c.name).sort()).toEqual(['Dining out', 'Groceries']);
  expect((await storedSettings(page)).bucketChanges).toEqual([{ month: '2027-02', amountCents: 180000 }]);
  await b.close();
});
