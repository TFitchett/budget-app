import { expect, test, type Locator, type Page } from '@playwright/test';
import { firstRun, seed, slowWrites, storedCategories, typeAmount, typeTitle } from './helpers';

test('a new category appears on the tiles and an archived one leaves them', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Categories' }).click();
  await page.getByLabel('New category').fill('Coffee');
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByRole('button', { name: 'Rename Transport' }).click();
  await page.getByRole('button', { name: 'Archive Transport' }).click();
  await page.getByLabel('New category').fill('coffee');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByText('Coffee is already a category.')).toBeVisible();

  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByRole('button', { name: 'Coffee', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Transport', exact: true })).toHaveCount(0);
});

// Additions to the plan's test.

const main = (page: Page) => page.locator('main.categories');
const activeList = (page: Page) => main(page).getByRole('list', { name: 'Active categories' });
const archivedList = (page: Page) => main(page).getByRole('list', { name: 'Archived' });
const activeNames = (page: Page) => activeList(page).locator('.name');
const archivedNames = (page: Page) => archivedList(page).locator('.name');
const button = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true });
const newField = (page: Page) => page.getByLabel('New category');
const addButton = (page: Page) => page.getByRole('button', { name: 'Add category' });
const status = (page: Page) => page.getByRole('status');

async function toCategories(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: /Categories/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeFocused();
}

/** Archive lives in the rename panel: open the row, then Archive. */
async function archive(page: Page, name: string) {
  await button(page, `Rename ${name}`).click();
  await button(page, `Archive ${name}`).click();
}

async function addCategory(page: Page, name: string) {
  await newField(page).fill(name);
  await addButton(page).click();
}

/** The add-expense tiles' names in screen order; closes the sheet again. */
async function tileNames(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: 'Add expense' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add expense' });
  const names = await sheet.locator('.tile .name').allTextContents();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  return names;
}

const colorOf = (row: Locator) => row.locator('.key').getAttribute('style');
const row = (page: Page, name: string) => activeList(page).getByRole('listitem').filter({ has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });

test('the list shows each active category on one row: its color, its name to rename, and two arrows', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  expect(await colorOf(row(page, 'Groceries'))).toMatch(/--cat-0\b/);
  expect(await colorOf(row(page, 'Transport'))).toMatch(/--cat-2\b/);
  await expect(row(page, 'Dining out').getByRole('button')).toHaveText(['Dining out', '', '']);
  await expect(row(page, 'Dining out').getByRole('button').first()).toHaveAccessibleName('Rename Dining out');
  // One row, at least 56px tall, with the arrows on the name's line.
  const rowBox = (await row(page, 'Dining out').boundingBox())!;
  expect(rowBox.height).toBeGreaterThanOrEqual(56);
  const nameBox = (await button(page, 'Rename Dining out').boundingBox())!;
  const upBox = (await button(page, 'Move Dining out up').boundingBox())!;
  expect(Math.abs((upBox.y + upBox.height / 2) - (nameBox.y + nameBox.height / 2))).toBeLessThan(2);
  expect(upBox.x).toBeGreaterThan(nameBox.x + nameBox.width - 0.5);
  await expect(button(page, 'Move Groceries up')).toBeDisabled();
  await expect(button(page, 'Move Groceries down')).toBeEnabled();
  await expect(button(page, 'Move Transport up')).toBeEnabled();
  await expect(button(page, 'Move Transport down')).toBeDisabled();
  await expect(archivedList(page)).toHaveCount(0);
  for (const control of await main(page).getByRole('button').all()) {
    const box = (await control.boundingBox())!;
    expect(box.height, await control.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
  }
  expect((await newField(page).boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

test('a new category takes its place at the end of the list and the tiles', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await addCategory(page, '  Coffee   beans ');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport', 'Coffee beans']);
  await expect(newField(page)).toHaveValue('');
  await expect(newField(page)).toBeFocused();
  await expect(status(page)).toHaveText('');
  expect(await colorOf(row(page, 'Coffee beans'))).toMatch(/--cat-3\b/);
  expect(await tileNames(page)).toEqual(['Groceries', 'Dining out', 'Transport', 'Coffee beans']);
  // A name past 24 characters is cut at 24.
  await addCategory(page, 'A very long category name indeed');
  await expect(activeNames(page).last()).toHaveText('A very long category nam');
});

test('Rename opens a field, saves the new name and returns focus; Cancel and Escape keep the old one', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await button(page, 'Rename Dining out').click();
  const input = main(page).getByLabel('Name for Dining out');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Dining out');
  await expect(button(page, 'Move Dining out up')).toHaveCount(0);
  // The panel's buttons, in order: Archive at the left, then Cancel and Save name.
  const panel = activeList(page).getByRole('listitem').nth(1);
  await expect(panel.getByRole('button')).toHaveText(['Archive', 'Cancel', 'Save name']);
  await expect(panel.getByRole('button').first()).toHaveAccessibleName('Archive Dining out');
  await input.fill('Takeaway');
  await button(page, 'Cancel').click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(button(page, 'Rename Dining out')).toBeFocused();

  await button(page, 'Rename Dining out').click();
  await input.fill('Takeaway');
  await input.press('Escape');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(button(page, 'Rename Dining out')).toBeFocused();

  await button(page, 'Rename Dining out').click();
  await input.fill('  Eating   out ');
  await button(page, 'Save name').click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Eating out', 'Transport']);
  await expect(button(page, 'Rename Eating out')).toBeFocused();
  await expect(status(page)).toHaveText('');
  const stored = await storedCategories(page);
  expect(stored.find((c) => c.name === 'Eating out')).toMatchObject({ order: 1, colorIndex: 1, archived: false });
});

test('a blank or taken name is refused beside the rename field', async ({ page }) => {
  await firstRun(page);
  await seed(page, { extraCategories: ['Pets'], archived: ['Pets'] });
  await toCategories(page);
  await button(page, 'Rename Dining out').click();
  const input = main(page).getByLabel('Name for Dining out');
  for (const [name, message] of [['   ', 'Enter a name.'], [' groceries ', 'Groceries is already a category.'], ['PETS', 'Pets is already a category.']] as const) {
    await input.fill(name);
    await input.press('Enter');
    const error = main(page).getByText(message);
    await expect(error).toBeVisible();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect((await input.getAttribute('aria-describedby'))?.split(' ')).toContain(await error.getAttribute('id'));
    await expect(input).toBeFocused();
  }
  // Typing clears the message; a change of case to its own name is allowed.
  await input.fill('dining OUT');
  await expect(main(page).locator('.field-error')).toHaveCount(0);
  await input.press('Enter');
  await expect(activeNames(page)).toHaveText(['Groceries', 'dining OUT', 'Transport']);
});

test('a renamed category shows its new name everywhere', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-15' }] });
  await toCategories(page);
  await button(page, 'Rename Groceries').click();
  await main(page).getByLabel('Name for Groceries').fill('Food shop');
  await button(page, 'Save name').click();
  await expect(activeNames(page).first()).toHaveText('Food shop');

  expect(await tileNames(page)).toEqual(['Food shop', 'Dining out', 'Transport']);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('region', { name: 'Spending by category' }).getByRole('listitem')).toHaveText([/^Food shop\s*\$40\.00/]);
  await expect(page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem')).toHaveText([/^Food shop/]);
  await page.getByRole('link', { name: 'History' }).click();
  const historyRows = page.locator('main.history').getByRole('list').getByRole('button');
  await expect(historyRows).toHaveCount(1);
  await expect(historyRows.first()).toHaveAccessibleName('Food shop, $40.00');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '5');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Food shop', exact: true }).click();
  await expect(status(page)).toHaveText(/^Added \$5\.00 to Food shop\s*Undo$/);
});

test('Move up and Move down reorder the list and the tiles, and keep focus on the moved row', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await button(page, 'Move Groceries down').click();
  await expect(activeNames(page)).toHaveText(['Dining out', 'Groceries', 'Transport']);
  await expect(button(page, 'Move Groceries down')).toBeFocused();
  // Pressed again, it moves again; at the bottom its Down is disabled and focus moves to its Up.
  await page.keyboard.press('Enter');
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport', 'Groceries']);
  await expect(button(page, 'Move Groceries down')).toBeDisabled();
  await expect(button(page, 'Move Groceries up')).toBeFocused();
  await button(page, 'Move Transport up').click();
  await expect(activeNames(page)).toHaveText(['Transport', 'Dining out', 'Groceries']);
  await expect(button(page, 'Move Transport down')).toBeFocused();
  expect((await storedCategories(page)).filter((c) => !c.archived).map((c) => [c.name, c.order]).sort((a, b) => Number(a[1]) - Number(b[1])))
    .toEqual([['Transport', 0], ['Dining out', 1], ['Groceries', 2]]);
  expect(await tileNames(page)).toEqual(['Transport', 'Dining out', 'Groceries']);
  await page.reload();
  await expect(activeNames(page)).toHaveText(['Transport', 'Dining out', 'Groceries']);
});

test('Archive toasts with Undo, and Undo puts the category back in its place', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await archive(page, 'Dining out');
  await expect(status(page)).toHaveText(/^Archived Dining out\s*Undo$/);
  await expect(activeNames(page)).toHaveText(['Groceries', 'Transport']);
  await expect(archivedNames(page)).toHaveText(['Dining out']);
  await expect(button(page, 'Rename Transport')).toBeFocused();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(archivedList(page)).toHaveCount(0);
  await expect(button(page, 'Rename Dining out')).toBeFocused();
  const stored = await storedCategories(page);
  expect(stored.map((c) => [c.name, c.order, c.archived, c.colorIndex]).sort((a, b) => Number(a[1]) - Number(b[1])))
    .toEqual([['Groceries', 0, false, 0], ['Dining out', 1, false, 1], ['Transport', 2, false, 2]]);
  expect(await tileNames(page)).toEqual(['Groceries', 'Dining out', 'Transport']);
  // Archiving the last row moves focus to the row above it.
  await archive(page, 'Transport');
  await expect(button(page, 'Rename Dining out')).toBeFocused();
  expect(await tileNames(page)).toEqual(['Groceries', 'Dining out']);
});

test('the last active category cannot be archived', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries', 'Dining out']);
  await toCategories(page);
  await archive(page, 'Dining out');
  await expect(activeNames(page)).toHaveText(['Groceries']);
  await archive(page, 'Groceries');
  const error = main(page).getByText('Keep at least one category.');
  await expect(error).toBeVisible();
  expect((await button(page, 'Archive Groceries').getAttribute('aria-describedby'))?.split(' ')).toContain(await error.getAttribute('id'));
  // The panel stays open on Groceries, the one active row.
  await expect(activeList(page).getByRole('listitem')).toHaveCount(1);
  await expect(main(page).getByLabel('Name for Groceries')).toBeVisible();
  expect((await storedCategories(page)).find((c) => c.name === 'Groceries')!.archived).toBe(false);
  // Any other action clears the message.
  await button(page, 'Restore Dining out').click();
  await expect(error).toHaveCount(0);
});

test('Restore brings an archived category back at the end with its own color', async ({ page }) => {
  await firstRun(page);
  await seed(page, { extraCategories: ['Pets', 'Coffee'], archived: ['Pets', 'Coffee'] });
  await toCategories(page);
  await expect(main(page).getByRole('heading', { level: 2, name: 'Archived' })).toBeVisible();
  await expect(archivedNames(page)).toHaveText(['Pets', 'Coffee']);
  await archive(page, 'Groceries');
  await expect(archivedNames(page)).toHaveText(['Pets', 'Coffee', 'Groceries']);
  await button(page, 'Restore Groceries').click();
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport', 'Groceries']);
  await expect(archivedNames(page)).toHaveText(['Pets', 'Coffee']);
  await expect(button(page, 'Rename Groceries')).toBeFocused();
  expect(await colorOf(row(page, 'Groceries'))).toMatch(/--cat-0\b/);
  await button(page, 'Restore Pets').click();
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport', 'Groceries', 'Pets']);
  expect(await colorOf(row(page, 'Pets'))).toMatch(/--cat-3\b/);
  expect(await tileNames(page)).toEqual(['Dining out', 'Transport', 'Groceries', 'Pets']);
  const stored = await storedCategories(page);
  expect(stored.filter((c) => !c.archived).map((c) => c.order).sort()).toEqual([0, 1, 2, 3]);
});

test('a new name that matches an archived category is refused', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await archive(page, 'Transport');
  await addCategory(page, ' TRANSPORT ');
  const error = main(page).getByText('Transport is already a category.');
  await expect(error).toBeVisible();
  expect((await newField(page).getAttribute('aria-describedby'))?.split(' ')).toContain(await error.getAttribute('id'));
  await expect(newField(page)).toHaveValue(' TRANSPORT ');
  await addCategory(page, '   ');
  await expect(main(page).getByText('Enter a name.')).toBeVisible();
  expect(await storedCategories(page)).toHaveLength(3);
  await newField(page).fill('Bus');
  await expect(main(page).locator('.field-error')).toHaveCount(0);
});

test('a ninth category takes a less-used color rather than the first one\'s', async ({ page }) => {
  const eight = ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel'];
  await firstRun(page, '1800', eight);
  await toCategories(page);
  for (const [i, name] of eight.entries()) expect(await colorOf(row(page, name))).toMatch(new RegExp(`--cat-${i}\\b`));
  await archive(page, 'Fun');
  await expect(archivedNames(page)).toHaveText(['Fun']);
  await addCategory(page, 'Coffee');
  expect(await colorOf(row(page, 'Coffee'))).toMatch(/--cat-3\b/);
  expect(await colorOf(row(page, 'Coffee'))).not.toBe(await colorOf(row(page, 'Groceries')));
});

test('an archived category leaves the tiles and stays in History, past legends and its entry\'s edit sheet', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 2500, category: 'Transport', date: '2027-02-10' },
      { amountCents: 1200, category: 'Transport', date: '2027-03-12' },
    ],
  });
  await toCategories(page);
  await archive(page, 'Transport');
  expect(await tileNames(page)).toEqual(['Groceries', 'Dining out']);

  await page.getByRole('link', { name: 'History' }).click();
  const historyRows = page.locator('main.history').getByRole('list').getByRole('button');
  await expect(historyRows).toHaveCount(1);
  await expect(historyRows.first()).toHaveAccessibleName('Transport, $12.00');
  await historyRows.first().click();
  const sheet = page.getByRole('dialog', { name: 'Edit expense' });
  await expect(sheet.getByRole('button', { name: 'Transport', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('region', { name: 'Spending by category' }).getByRole('listitem')).toHaveText([/^Transport\s*\$25\.00/]);
});

test('a failed write says so and leaves the list as stored', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  await button(page, 'Move Groceries down').click();
  await expect(status(page)).toHaveText('Could not save. Try again.');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await archive(page, 'Transport');
  await expect(status(page)).toHaveText('Could not save. Try again.');
  // The panel stays open on Transport; Cancel shows the list as stored.
  await button(page, 'Cancel').click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await addCategory(page, 'Coffee');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(newField(page)).toHaveValue('Coffee');
  await button(page, 'Rename Groceries').click();
  await main(page).getByLabel('Name for Groceries').fill('Food');
  await button(page, 'Save name').click();
  await expect(status(page)).toHaveText('Could not save. Try again.');
  await expect(main(page).getByLabel('Name for Groceries')).toHaveValue('Food');
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport']);
});

// Races: each change is computed from the list as the write chain finds it, not as it was at the
// tap, so a change queued behind a slow one builds on it.

test('a rename then an immediate move keeps the new name and moves the row', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await slowWrites(page);
  await button(page, 'Rename Dining out').click();
  await main(page).getByLabel('Name for Dining out').fill('Restaurants');
  await button(page, 'Save name').click();
  await button(page, 'Move Groceries down').click();
  await expect(activeNames(page)).toHaveText(['Restaurants', 'Groceries', 'Transport']);
  const stored = await storedCategories(page);
  expect(stored.map((c) => [c.name, c.order]).sort((a, b) => Number(a[1]) - Number(b[1])))
    .toEqual([['Restaurants', 0], ['Groceries', 1], ['Transport', 2]]);
});

test('two immediate Move down taps move the row two places', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await slowWrites(page);
  await button(page, 'Move Groceries down').click();
  await button(page, 'Move Groceries down').click();
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport', 'Groceries']);
  expect(await tileNames(page)).toEqual(['Dining out', 'Transport', 'Groceries']);
});

test('an archive then an immediate add keeps both, with the order dense', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await button(page, 'Rename Transport').click();
  await slowWrites(page);
  await button(page, 'Archive Transport').click();
  await addCategory(page, 'Coffee');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Coffee']);
  await expect(archivedNames(page)).toHaveText(['Transport']);
  const stored = await storedCategories(page);
  expect(stored.map((c) => [c.name, c.order, c.archived]).sort((a, b) => Number(a[1]) - Number(b[1])))
    .toEqual([['Groceries', 0, false], ['Dining out', 1, false], ['Coffee', 2, false], ['Transport', 3, true]]);
  // Coffee took Transport's color, the one no active category uses now.
  expect(await colorOf(row(page, 'Coffee'))).toMatch(/--cat-2\b/);
});

test('at 360x640 a 24-character name wraps inside its row and no control overlaps another', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page);
  await seed(page, { extraCategories: ['Wwwwwwwwwwwwwwwwwwwwwwww', 'Subscriptions and stream'] });
  await toCategories(page);
  const rows = activeList(page).getByRole('listitem');
  await expect(rows).toHaveCount(5);
  const docWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(docWidth).toBeLessThanOrEqual(360);
  const card = (await main(page).locator('.card.list').boundingBox())!;
  for (const r of await rows.all()) {
    const rowBox = (await r.boundingBox())!;
    const nameBox = (await r.locator('.name').boundingBox())!;
    const buttons = await Promise.all((await r.getByRole('button').all()).map(async (b) => (await b.boundingBox())!));
    expect(buttons).toHaveLength(3);
    // The name sits inside its button; the name wraps to two lines at most.
    const [nameButton, up, down] = buttons as [typeof card, typeof card, typeof card];
    expect(nameBox.x).toBeGreaterThanOrEqual(nameButton.x - 0.5);
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(nameButton.x + nameButton.width + 0.5);
    // Real names of 24 characters take two lines at most; 24 W's, the widest letters, take three.
    const lines = (await r.locator('.name').textContent())!.startsWith('Www') ? 3 : 2;
    expect(nameBox.height).toBeLessThanOrEqual(lines * 16 * 1.3 + 1);
    // Every control stays inside the card across, and inside its row's band down the page.
    for (const b of buttons) {
      expect(b.x).toBeGreaterThanOrEqual(card.x - 0.5);
      expect(b.x + b.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
      expect(b.y).toBeGreaterThanOrEqual(rowBox.y - 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 0.5);
    }
    // The arrows stay on the row, at the right, past the name.
    expect(up.x).toBeGreaterThanOrEqual(nameButton.x + nameButton.width - 0.5);
    expect(down.x).toBeGreaterThanOrEqual(up.x + up.width - 0.5);
  }
});

// Review fixes.

test('an Undo that changes nothing leaves no focus target behind', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun']);
  await toCategories(page);
  await archive(page, 'Fun');
  await button(page, 'Restore Fun').click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport', 'Fun']);
  // Fun is active again, so the archive's Undo writes nothing; focus goes to Fun's row.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport', 'Fun']);
  await expect(button(page, 'Rename Fun')).toBeFocused();
  await addCategory(page, 'Coffee');
  await expect(activeNames(page).last()).toHaveText('Coffee');
  await expect(newField(page)).toBeFocused();
});

test('text typed while an add is in flight is kept', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await slowWrites(page);
  await addCategory(page, 'Coffee');
  await newField(page).fill('Books');
  await expect(activeNames(page).last()).toHaveText('Coffee');
  await expect(newField(page)).toHaveValue('Books');
});

test('a row stays clear of the archive toast, so Restore can be pressed while it shows', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets']);
  await toCategories(page);
  await archive(page, 'Pets');
  await expect(status(page)).toHaveText(/^Archived Pets\s*Undo$/);
  await button(page, 'Restore Pets').click({ timeout: 3000 });
  await expect(activeNames(page).last()).toHaveText('Pets');
});

test('an archived category whose name an active one now has is refused on Restore', async ({ page }) => {
  await firstRun(page);
  await seed(page, { extraCategories: ['groceries'], archived: ['groceries'] });
  await toCategories(page);
  await button(page, 'Restore groceries').click();
  const error = main(page).getByText('Groceries is already a category.');
  await expect(error).toBeVisible();
  expect((await button(page, 'Restore groceries').getAttribute('aria-describedby'))?.split(' ')).toContain(await error.getAttribute('id'));
  await expect(archivedNames(page)).toHaveText(['groceries']);
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  expect((await storedCategories(page)).find((c) => c.id === 'seed-category-1')!.archived).toBe(true);
});

test('at 360x640 seven categories leave the New category field a short scroll away', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets']);
  await toCategories(page);
  const box = (await newField(page).boundingBox())!;
  // Page coordinates at the top of the screen: no more than about a quarter screen of scroll.
  expect(box.y + box.height).toBeLessThanOrEqual(640 + 160);
});

test('two immediate Move down presses move the row twice and keep focus on it', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await button(page, 'Move Groceries down').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(activeNames(page)).toHaveText(['Dining out', 'Transport', 'Groceries']);
  // At the bottom its Down is disabled, so focus stays on the row through its Up.
  await expect(button(page, 'Move Groceries up')).toBeFocused();
});

test('closing the add sheet never takes focus back from a field the person has moved to', async ({ page }) => {
  await firstRun(page);
  await toCategories(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add expense' });
  await sheet.getByRole('button', { name: 'Close' }).click();
  // No wait for the sheet to go or for focus to return: the person taps the field and types.
  await newField(page).click();
  await page.keyboard.type('Tea');
  await page.keyboard.type('s');
  await expect(newField(page)).toHaveValue('Teas');
  await expect(newField(page)).toBeFocused();
  await expect(sheet).toHaveCount(0);
});

const suggestions = (page: Page) => main(page).getByRole('group', { name: 'Suggestions' });
const suggestion = (page: Page, name: string) => suggestions(page).getByRole('button', { name, exact: true });

test('one tap adds a suggestion setup left out, and it stays in place, marked as added', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries']);
  await toCategories(page);
  await expect(suggestions(page).getByRole('button')).toHaveCount(11);
  await expect(suggestion(page, 'Add Groceries')).toHaveCount(0);
  const before = (await suggestion(page, 'Add Transport').boundingBox())!;
  expect(before.height).toBeGreaterThanOrEqual(48);

  // By keyboard here: Safari gives a tapped button no focus, and focus must not be lost.
  await suggestion(page, 'Add Dining out').press('Enter');
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out']);
  await expect(suggestion(page, 'Dining out, added')).toBeFocused();
  await expect(suggestion(page, 'Dining out, added')).toHaveAttribute('aria-disabled', 'true');
  // The others keep their places in the group, so a quick second tap lands on the same one.
  await expect(suggestions(page).getByRole('button')).toHaveCount(11);
  await suggestion(page, 'Dining out, added').click({ force: true });
  await suggestion(page, 'Add Transport').click();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  expect(await tileNames(page)).toEqual(['Groceries', 'Dining out', 'Transport']);

  // The next visit lists only what is left, and a reload keeps the additions.
  await page.reload();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(suggestions(page).getByRole('button')).toHaveCount(9);
});

test('two quick taps on one suggestion add it once, with no error', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries']);
  await toCategories(page);
  await slowWrites(page, 400);
  await suggestion(page, 'Add Pets').dblclick();
  await expect(suggestion(page, 'Pets, added')).toBeVisible();
  await expect(activeNames(page)).toHaveText(['Groceries', 'Pets']);
  await expect(main(page).locator('.field-error')).toHaveCount(0);
  expect((await storedCategories(page)).map((c) => c.name).sort()).toEqual(['Groceries', 'Pets']);
});

test('the suggestions go away once every one is in use', async ({ page }) => {
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions']);
  await toCategories(page);
  await expect(newField(page)).toBeVisible();
  await expect(suggestions(page)).toHaveCount(0);
});

for (const height of [640, 780, 1100]) {
  test(`suggestions keep their place on the screen as the list above grows, at ${height}px tall`, async ({ page }) => {
    await page.setViewportSize({ width: 402, height });
    await firstRun(page, '1800', ['Groceries']);
    await toCategories(page);
    await suggestions(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    // Where a person saw each one, before the first tap: every tap goes to that spot, as a finger would.
    const names = ['Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets'];
    const spots = [];
    for (const name of names) {
      const box = (await suggestion(page, `Add ${name}`).boundingBox())!;
      spots.push({ name, x: box.x + box.width / 2, y: box.y + box.height / 2 });
    }
    for (const { name, x, y } of spots) {
      await page.touchscreen.tap(x, y);
      await expect(suggestion(page, `${name}, added`)).toBeVisible();
      const box = (await suggestion(page, `${name}, added`).boundingBox())!;
      expect(Math.abs(box.y + box.height / 2 - y), name).toBeLessThanOrEqual(1);
    }
    await expect(activeNames(page)).toHaveText(['Groceries', ...names]);
  });
}
