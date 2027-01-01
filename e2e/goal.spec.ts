import { expect, test, type Page } from '@playwright/test';
import { firstRun, seed, slowWrites, storedSettings, typeAmount, typeTitle } from './helpers';

test('a goal edit changes the left figure on Home', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '300');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,500.00');

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Monthly bucket').fill('2100');
  await page.getByRole('button', { name: 'Save bucket' }).click();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$300.00 spent of $2,100.00');

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
});

// Departure from the plan's test: Save bucket is disabled until the value parses and differs from
// the current bucket (brief addition 1), so the test cannot press it on `abc`. The message shows
// beside the field as soon as the value is invalid, and nothing is saved.
test('an invalid bucket is refused', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Monthly bucket').fill('abc');
  await expect(page.getByRole('button', { name: 'Save bucket' })).toBeDisabled();
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
  await page.getByLabel('Monthly bucket').press('Enter');
  expect((await storedSettings(page)).bucketChanges).toEqual([{ month: '2027-02', amountCents: 180000 }]);
});

// Additions to the plan's tests.

const settingsMain = (page: Page) => page.locator('main.settings');
const field = (page: Page) => page.getByLabel('Monthly bucket');
const save = (page: Page) => page.getByRole('button', { name: 'Save bucket' });

async function toSettings(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
}

test('Settings shows the bucket, categories, backup and about sections', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Monthly bucket', 'Categories', 'Backup', 'Shared expenses', 'About']);
  await expect(field(page)).toHaveValue('1800');
  await expect(page.getByText('Applies to March and later months. Earlier months keep their bucket.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Categories/ })).toHaveAccessibleName('Categories 3 categories');
  await expect(page.getByRole('link', { name: /Backup/ })).toHaveAccessibleName('Backup No backup yet');
  await expect(settingsMain(page).getByRole('definition')).toHaveText('1.3.0');
  await expect(settingsMain(page).getByRole('term')).toHaveText('Version');
  await expect(page.getByText('Everything stays on this phone.')).toBeVisible();

  // Counts follow the data: one more category, an archived one left out, and the backup's age.
  await page.getByRole('link', { name: 'Home' }).click();
  await seed(page, { extraCategories: ['Coffee', 'Pets'], archived: ['Pets'], lastBackupAt: '2027-03-05' });
  await toSettings(page);
  await expect(page.getByRole('link', { name: /Categories/ })).toHaveAccessibleName('Categories 4 categories');
  await expect(page.getByRole('link', { name: /Backup/ })).toHaveAccessibleName('Backup Last backup 12 days ago');
  await page.getByRole('link', { name: 'Home' }).click();
  await seed(page, { lastBackupAt: '2027-03-17' });
  await toSettings(page);
  await expect(page.getByRole('link', { name: /Backup/ })).toHaveAccessibleName('Backup Last backup today');
});

test('the Categories and Backup rows open their screens, and the back control returns to Settings', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await page.getByRole('link', { name: /Categories/ }).click();
  await expect(page).toHaveURL(/#\/categories$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeFocused();
  const back = page.getByRole('button', { name: 'Back to Settings' });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await back.click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
  // It went back a step rather than adding one.
  await page.goForward();
  await expect(page).toHaveURL(/#\/categories$/);

  // From a pasted link it replaces itself with Settings and the history does not grow.
  await page.evaluate(() => history.replaceState(null, '', '#/categories'));
  const length = await page.evaluate(() => history.length);
  await page.getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  expect(await page.evaluate(() => history.length)).toBe(length);

  await page.getByRole('link', { name: /Backup/ }).click();
  await expect(page).toHaveURL(/#\/backup$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Backup' })).toBeVisible();
});

test('Save bucket waits for a valid change, and a zero or empty bucket saves nothing', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await expect(save(page)).toBeDisabled();
  await field(page).fill('1800.00');
  await expect(save(page)).toBeDisabled();
  await field(page).fill('');
  await expect(save(page)).toBeDisabled();
  await expect(page.getByText('Enter an amount above zero, such as 1800.')).toHaveCount(0);
  await field(page).fill('0');
  await expect(save(page)).toBeDisabled();
  const error = page.getByText('Enter an amount above zero, such as 1800.');
  await expect(error).toBeVisible();
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  const describedBy = await field(page).getAttribute('aria-describedby');
  expect(describedBy?.split(' ')).toContain(await error.getAttribute('id'));
  await field(page).fill('1,950.50');
  await expect(error).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  for (const target of [save(page), field(page)]) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

test('a saved bucket toasts with Undo, and Undo puts the bucket changes back exactly', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  const before = (await storedSettings(page)).bucketChanges;
  await field(page).fill('2100');
  await save(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Bucket set to \$2,100\.00 a month\s*Undo$/);
  await expect(field(page)).toBeFocused();
  await expect(save(page)).toBeDisabled();
  expect((await storedSettings(page)).bucketChanges).toEqual([...before, { month: '2027-03', amountCents: 210000 }]);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(field(page)).toHaveValue('1800');
  await expect(field(page)).toBeFocused();
  expect((await storedSettings(page)).bucketChanges).toEqual(before);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
});

test('a second edit in the same month replaces the first', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await field(page).fill('2100');
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('Bucket set to $2,100.00 a month');
  await field(page).fill('1950.5');
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('Bucket set to $1,950.50 a month');
  expect((await storedSettings(page)).bucketChanges).toEqual([
    { month: '2027-02', amountCents: 180000 },
    { month: '2027-03', amountCents: 195050 },
  ]);
  // Undo of the second edit returns to the first, not to the setup bucket.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(field(page)).toHaveValue('2100');
  expect((await storedSettings(page)).bucketChanges).toEqual([
    { month: '2027-02', amountCents: 180000 },
    { month: '2027-03', amountCents: 210000 },
  ]);
});

test('an Undo tapped while a newer bucket edit is in flight refuses and keeps the newer bucket', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await field(page).fill('2100');
  await save(page).click();
  await expect(page.getByRole('status')).toContainText('Bucket set to $2,100.00 a month');
  await slowWrites(page);
  await field(page).fill('2200');
  await save(page).click();
  // The first edit's toast is still up; its Undo queues behind the second edit.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status')).toHaveText('Could not undo. Try again.');
  expect((await storedSettings(page)).bucketChanges).toEqual([
    { month: '2027-02', amountCents: 180000 },
    { month: '2027-03', amountCents: 220000 },
  ]);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$2,200.00');
});

test('a failed bucket save says so and keeps the typed value', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  await field(page).fill('2100');
  await save(page).click();
  await expect(page.getByRole('status')).toHaveText('Could not save. Try again.');
  await expect(field(page)).toHaveValue('2100');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
});

test('a value typed while a bucket save is in flight is kept', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  await slowWrites(page);
  await field(page).fill('2100');
  await save(page).click();
  await field(page).fill('2600');
  await expect(page.getByRole('status')).toContainText('Bucket set to $2,100.00 a month');
  await expect(field(page)).toHaveValue('2600');
  await expect(save(page)).toBeEnabled();
});

test('the Settings title sits centered at the same height as the titles of the other screens', async ({ page }) => {
  await firstRun(page);
  await toSettings(page);
  const viewport = page.viewportSize()!;
  const settings = (await page.getByRole('heading', { level: 1, name: 'Settings' }).boundingBox())!;
  expect(Math.abs(settings.x + settings.width / 2 - viewport.width / 2)).toBeLessThan(2);
  await page.getByRole('link', { name: /Categories/ }).click();
  const categories = (await page.getByRole('heading', { level: 1, name: 'Categories' }).boundingBox())!;
  expect(Math.abs(settings.y - categories.y)).toBeLessThan(1);
});
