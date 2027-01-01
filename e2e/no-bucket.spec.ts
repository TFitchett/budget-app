import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { firstRun, open, seed, storedSettings, typeAmount, typeTitle } from './helpers';

const track = (page: Page) => page.getByRole('checkbox', { name: 'Just track my spending' });
const spent = (page: Page) => page.getByTestId('spent-figure');
const start = (page: Page) => page.getByRole('button', { name: 'Start' });

async function trackOnly(page: Page) {
  await open(page);
  await track(page).check();
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await start(page).click();
  await expect(spent(page)).toBeVisible();
}

async function add(page: Page, amount: string) {
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, amount);
  await typeTitle(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('setup without a bucket: Home shows what is spent and nothing about a limit', async ({ page }) => {
  await open(page);
  await expect(start(page)).toBeDisabled();
  await track(page).check();
  await expect(page.getByLabel('Monthly bucket')).toBeDisabled();
  await expect(start(page)).toBeDisabled(); // a category is still needed
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await expect(page.getByText('Tracking only, 1 category.')).toBeVisible();
  await start(page).click();
  await expect(spent(page)).toHaveText('$0.00');
  await add(page, '12.50');
  await expect(spent(page)).toHaveText('$12.50');
  const card = page.getByRole('region', { name: 'Spent this month' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByTestId('left-figure')).toHaveCount(0);
  await expect(page.getByText('Over budget')).toHaveCount(0);
  await expect(page.locator('.legend .name')).toHaveText(['Groceries']);
  await page.reload();
  await expect(spent(page)).toHaveText('$12.50');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('region', { name: 'Spent in February' })).toBeVisible();
});

test('the choice in setup keeps a typed amount, and turning it off brings the bucket back', async ({ page }) => {
  await open(page);
  await page.getByLabel('Monthly bucket').fill('0');
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
  await track(page).check();
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toHaveCount(0);
  await track(page).uncheck();
  await page.getByLabel('Monthly bucket').fill('900');
  await track(page).check();
  await track(page).uncheck();
  await expect(page.getByLabel('Monthly bucket')).toHaveValue('900');
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await start(page).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$900.00');
});

test('Settings adds a bucket to a track-only budget, with Undo', async ({ page }) => {
  await trackOnly(page);
  await add(page, '5');
  await page.getByRole('link', { name: 'Settings' }).click();
  const field = page.getByLabel('Monthly bucket');
  await expect(field).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Stop using a bucket' })).toHaveCount(0);
  await field.fill('700');
  await page.getByRole('button', { name: 'Save bucket' }).click();
  await expect(page.getByRole('button', { name: 'Stop using a bucket' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(field).toHaveValue('');
  await field.fill('700');
  await page.getByRole('button', { name: 'Save bucket' }).click();
  await expect(page.getByRole('button', { name: 'Stop using a bucket' })).toBeVisible();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$695.00');
});

test('Settings turns the bucket off from this month on, with Undo; earlier months keep theirs', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries']);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-02-10' }] });
  await page.getByRole('link', { name: 'Settings' }).click();
  const stop = page.getByRole('button', { name: 'Stop using a bucket' });
  await stop.click();
  await expect(page.getByRole('status')).toContainText('Bucket turned off');
  await expect(page.getByLabel('Monthly bucket')).toHaveValue('');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused(); // no keyboard pops up
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Monthly bucket')).toHaveValue('1800');
  await stop.click();
  await expect(stop).toHaveCount(0);
  expect((await storedSettings(page)).bucketChanges).toEqual([{ month: '2027-02', amountCents: 180000 }, { month: '2027-03', amountCents: 0 }]);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(spent(page)).toHaveText('$0.00');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
});

test('a track-only backup restores as track-only, and the review says the bucket goes', async ({ page, browser }) => {
  await trackOnly(page);
  await add(page, '12.50');
  await page.goto('./#/backup');
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false }); });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup' }).click()]);
  const text = await readFile((await download.path())!, 'utf8');
  const context = await browser.newContext();
  const other = await context.newPage();
  await firstRun(other, '900', ['Groceries']);
  await other.goto('./#/backup');
  await other.getByRole('button', { name: 'Paste backup text' }).click();
  await other.getByLabel('Backup text', { exact: true }).fill(text);
  await other.getByRole('button', { name: 'Check backup' }).click();
  await expect(other.getByText('Monthly bucket: $900.00 becomes none.')).toBeVisible();
  await other.getByRole('button', { name: 'Replace everything' }).click();
  await expect(other.getByRole('status')).toHaveText('Backup restored');
  await other.getByRole('link', { name: 'Home' }).click();
  await expect(spent(other)).toHaveText('$12.50');
  await context.close();
});
