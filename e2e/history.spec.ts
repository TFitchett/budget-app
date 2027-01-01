import { expect, test, type Page } from '@playwright/test';
import { firstRun, seed, slowWrites, storedExpenses, typeAmount, typeTitle } from './helpers';

async function add(page: Page, amount: string, category: string) {
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, amount);
  await typeTitle(page);
  await page.getByRole('button', { name: category, exact: true }).click();
}

test('an entry can be edited and the edit undone', async ({ page }) => {
  await firstRun(page);
  await add(page, '40', 'Groceries');
  await page.getByRole('link', { name: 'History' }).click();
  await page.getByRole('button', { name: /Groceries.*\$40\.00/ }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(page, '25');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: /Groceries.*\$25\.00/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /Groceries.*\$40\.00/ })).toBeVisible();
});

test('a deleted entry leaves the totals, and Undo brings it back', async ({ page }) => {
  await firstRun(page);
  await add(page, '40', 'Groceries');
  await page.getByRole('link', { name: 'History' }).click();
  await page.getByRole('button', { name: /Groceries.*\$40\.00/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Nothing logged in March yet. Add your first expense.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
});

// Additions to the plan's tests.

const editSheet = (page: Page) => page.getByRole('dialog', { name: 'Edit expense' });
const historyMain = (page: Page) => page.locator('main.history');
/** Every row of the History list, in screen order. */
const rows = (page: Page) => historyMain(page).getByRole('list').getByRole('button');
const toHistory = (page: Page) => page.getByRole('link', { name: 'History' }).click();
const saveButton = (page: Page) => editSheet(page).getByRole('button', { name: 'Save changes' });
/** Opens the edit sheet from a row and waits for its slide-up, which the test clock does not drive. */
async function openRow(page: Page, name: RegExp | string) {
  await historyMain(page).getByRole('list').getByRole('button', { name }).click();
  await editSheet(page).evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
}
/** Sets the edit sheet's date as the phone's picker does: value, then input and change. */
async function pickDate(page: Page, date: string) {
  await editSheet(page).getByRole('button', { name: /^Date:/ }).click();
  await page.getByLabel('Pick a date').evaluate((el: HTMLInputElement, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, date);
}

test('History groups the month by day, newest day first, newest entry first within a day', async ({ page }) => {
  await firstRun(page);
  const noon17 = new Date(2027, 2, 17, 12).getTime();
  await seed(page, {
    expenses: [
      { amountCents: 3000, category: 'Transport', date: '2027-03-12', note: 'Bus pass' },
      { amountCents: 6412, category: 'Groceries', date: '2027-03-17', note: 'weekly shop', createdAt: noon17 },
      { amountCents: 1840, category: 'Dining out', date: '2027-03-16' },
      { amountCents: 1250, category: 'Dining out', date: '2027-03-17', note: 'lunch', createdAt: noon17 + 60_000 },
      { amountCents: 9900, category: 'Groceries', date: '2027-02-27' }, // February: not listed
    ],
  });
  await toHistory(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/March 2027/);
  await expect(historyMain(page).getByRole('heading', { level: 2 })).toHaveText(['Today', 'Yesterday', 'Fri, Mar 12']);
  await expect(rows(page)).toHaveCount(4);
  const names = await rows(page).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(names).toEqual(['lunch, Dining out, $12.50', 'weekly shop, Groceries, $64.12', 'Dining out, $18.40', 'Bus pass, Transport, $30.00']);
  await expect(rows(page).nth(1)).toHaveAccessibleName('weekly shop, Groceries, $64.12');
  // Each row leads with its title, over its category, or with its category when it has no title.
  await expect(rows(page).nth(1)).toHaveText(/^weekly shop\s*Groceries\s*\$64\.12$/);
  await expect(rows(page).nth(2)).toHaveText(/^Dining out\s*\$18\.40$/);
  // Each day is a card under its own heading, not a landmark: a long month must not read as dozens of regions.
  await expect(historyMain(page).getByRole('region')).toHaveCount(0);
  const card = (day: string) => historyMain(page).locator('section').filter({ has: page.getByRole('heading', { level: 2, name: day, exact: true }) });
  await expect(card('Today').getByRole('button')).toHaveCount(2);
  // A day with two entries shows its total; a day with one does not repeat its amount.
  await expect(card('Today')).toHaveText(/^Today\s*\$76\.62\s*lunch/);
  await expect(card('Yesterday')).toHaveText(/^Yesterday\s*Dining out\s*\$18\.40$/);
  await expect(card('Fri, Mar 12')).toHaveText(/^Fri, Mar 12\s*Bus pass\s*Transport\s*\$30\.00$/);
  for (const row of await rows(page).all()) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  }
  // Every row wears its own category's color.
  const colors = await rows(page).evaluateAll((els) => els.map((el) => {
    const probe = document.createElement('span');
    document.body.append(probe);
    const of = (v: string) => { probe.style.color = v; return getComputedStyle(probe).color; };
    const key = getComputedStyle(el.querySelector('.key')!).backgroundColor;
    const out = [key, of('var(--cat-0)'), of('var(--cat-1)'), of('var(--cat-2)')];
    probe.remove();
    return out;
  }));
  const [dining, groceries, , transport] = colors;
  expect(groceries![0]).toBe(groceries![1]);
  expect(dining![0]).toBe(dining![2]);
  expect(transport![0]).toBe(transport![3]);
});

test('a future-dated entry sorts first and carries no flag', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 1000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 2000, category: 'Transport', date: '2027-03-20', note: 'train' },
    ],
  });
  await toHistory(page);
  await expect(historyMain(page).getByRole('heading', { level: 2 })).toHaveText(['Sat, Mar 20', 'Today']);
  await expect(rows(page).nth(0)).toHaveText(/^train\s*Transport\s*\$20\.00$/);
  // Home's recent list uses the same order.
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem').nth(0)).toContainText('Transport');
});

test('an empty month reads Nothing logged in February.', async ({ page }) => {
  await firstRun(page);
  await toHistory(page);
  await expect(historyMain(page).getByText('Nothing logged in March yet. Add your first expense.')).toBeVisible();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/February 2027/);
  await expect(historyMain(page).getByText('Nothing logged in February.')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test('the edit sheet opens prefilled, with the category pressed, Save changes and Delete', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 6412, category: 'Dining out', date: '2027-03-12', note: 'birthday dinner' }] });
  await toHistory(page);
  await openRow(page, 'birthday dinner, Dining out, $64.12');
  await expect(page).toHaveURL(/#\/history\?sheet=edit&id=seed-expense-1$/);
  const sheet = editSheet(page);
  await expect(sheet.getByRole('heading', { name: 'Edit expense' })).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$64.12');
  await expect(sheet.getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Fri, Mar 12');
  await expect(sheet.getByLabel('Title')).toHaveValue('birthday dinner');
  const tiles = sheet.getByRole('group', { name: 'Category' }).getByRole('button');
  await expect(tiles).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(saveButton(page)).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Delete' })).toBeVisible();
  // Escape closes the sheet, changes nothing, and focus returns to the row.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(rows(page).nth(0)).toBeFocused();
});

test('Save changes waits for a change and an amount above zero', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await expect(saveButton(page)).toBeDisabled();
  await typeAmount(page, '0');
  await expect(saveButton(page)).toBeEnabled();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(saveButton(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$0');
  await expect(saveButton(page)).toBeDisabled();
  // A different category with no amount still cannot save.
  await editSheet(page).getByRole('button', { name: 'Transport', exact: true }).click();
  await expect(saveButton(page)).toBeDisabled();
  await typeAmount(page, '40');
  await expect(saveButton(page)).toBeEnabled();
  await editSheet(page).getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(saveButton(page)).toBeDisabled();
});

test('changing only the category moves the entry and saves on Save changes', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17', note: 'snacks' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await openRow(page, /Groceries/);
  await editSheet(page).getByRole('button', { name: 'Dining out', exact: true }).click();
  // A tile tap selects; it does not save.
  await expect(editSheet(page)).toBeVisible();
  await expect(editSheet(page).getByRole('button', { name: 'Dining out', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(editSheet(page).getByRole('button', { name: 'Groceries', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await storedExpenses(page)).toEqual(before);
  await saveButton(page).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Dining out\s*Undo$/);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toHaveAccessibleName('snacks, Dining out, $40.00');
  await expect(rows(page).nth(0)).toBeFocused();
  expect(await storedExpenses(page)).toEqual([{ ...before[0]!, categoryId: expect.any(String) }]);
  expect((await storedExpenses(page))[0]!.categoryId).not.toBe(before[0]!.categoryId);
});

test('a title can change but not go, and an old expense without one still saves', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [
    { amountCents: 4000, category: 'Groceries', date: '2027-03-17', note: 'weekly shop' },
    { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
  ] });
  await page.getByRole('link', { name: 'History' }).click();
  await rows(page).nth(0).click();
  await editSheet(page).getByLabel('Title').fill(' ');
  await expect(saveButton(page)).toBeDisabled();
  await expect(editSheet(page).getByText('Add a title to save')).toBeVisible();
  await editSheet(page).getByLabel('Title').fill('big shop');
  await saveButton(page).click();
  await expect(rows(page).nth(0)).toHaveAccessibleName('big shop, Groceries, $40.00');
  // Saved before titles were required: its category leads, and its amount can change without one.
  await expect(rows(page).nth(1)).toHaveAccessibleName('Transport, $10.00');
  await rows(page).nth(1).click();
  await typeAmount(page, '5');
  await saveButton(page).click();
  await expect(rows(page).nth(1)).toHaveAccessibleName('Transport, $105.00');
});

test('changing only the title saves the trimmed title', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-12' }] });
  const [before] = await storedExpenses(page);
  await toHistory(page);
  await openRow(page, /Groceries/);
  await page.getByLabel('Title').fill('  refund pending  ');
  await page.getByLabel('Title').press('Enter');
  await saveButton(page).click();
  // Dated outside today, so the toast names the date the way a save does.
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Groceries for Mar 12\s*Undo$/);
  await expect(rows(page).nth(0)).toHaveAccessibleName('refund pending, Groceries, $40.00');
  expect(await storedExpenses(page)).toEqual([{ ...before!, note: 'refund pending' }]);
});

test('an edit into February leaves March and lands in February, on History and on Home', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-15' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-10' },
    ],
  });
  await expect(page.getByTestId('spent-line')).toHaveText('$50.00 spent of $1,800.00');
  await toHistory(page);
  await openRow(page, /Groceries/);
  await pickDate(page, '2027-02-10');
  await expect(editSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Wed, Feb 10');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Groceries for Feb 10\s*Undo$/);
  // The row has left the list, so focus goes to the History heading.
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Transport, $10.00');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$10.00 spent of $1,800.00');

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await toHistory(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/February 2027/);
  await expect(historyMain(page).getByRole('heading', { level: 2 })).toHaveText(['Wed, Feb 10']);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Groceries, $40.00');
});

test('Undo after an edit restores every field, and the restored record survives a reload', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 6412, category: 'Groceries', date: '2027-03-12', note: 'weekly shop' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await openRow(page, /Groceries/);
  await page.getByRole('button', { name: 'Backspace' }).click();
  await editSheet(page).getByRole('button', { name: 'Transport', exact: true }).click();
  await pickDate(page, '2027-03-16');
  await page.getByLabel('Title').fill('train');
  await page.getByLabel('Title').press('Enter');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$64\.10 in Transport for yesterday\s*Undo$/);
  const edited = await storedExpenses(page);
  expect(edited).toEqual([{ ...before[0]!, amountCents: 6410, categoryId: expect.any(String), date: '2027-03-16', note: 'train' }]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page).nth(0)).toHaveAccessibleName('weekly shop, Groceries, $64.12');
  await expect.poll(() => storedExpenses(page)).toEqual(before);
  await page.reload();
  await expect(rows(page).nth(0)).toHaveAccessibleName('weekly shop, Groceries, $64.12');
  expect(await storedExpenses(page)).toEqual(before);
});

test('Undo after a delete restores the same record, id and createdAt included', async ({ page }) => {
  await firstRun(page);
  await add(page, '40', 'Groceries');
  const before = await storedExpenses(page);
  expect(before).toHaveLength(1);
  await toHistory(page);
  await openRow(page, /Groceries/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(/^Deleted \$40\.00 from Groceries\s*Undo$/);
  // The row is gone, so focus goes to the History heading.
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  expect(await storedExpenses(page)).toEqual([]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect.poll(() => storedExpenses(page)).toEqual(before);
  // The toast took its Undo button away; focus lands on the restored row, not on the page.
  await expect(rows(page).nth(0)).toBeFocused();
});

test('an entry in an archived category opens with that tile present and pressed', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    archived: ['Transport'],
    expenses: [{ amountCents: 1500, category: 'Transport', date: '2027-03-11', note: 'taxi' }],
  });
  await toHistory(page);
  await openRow(page, 'taxi, Transport, $15.00');
  const tiles = editSheet(page).getByRole('group', { name: 'Category' }).getByRole('button');
  await expect(tiles).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await expect(tiles.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  // The add sheet still hides it.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByRole('dialog', { name: 'Add expense' }).getByRole('group', { name: 'Tap a category to save' }).getByRole('button'))
    .toHaveText(['Groceries', 'Dining out']);
});

test('in an archived category, picking away and back re-disables Save, and another pick saves', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    archived: ['Transport'],
    expenses: [{ amountCents: 1500, category: 'Transport', date: '2027-03-11', note: 'taxi' }],
  });
  const [before] = await storedExpenses(page);
  await toHistory(page);
  await openRow(page, 'taxi, Transport, $15.00');
  const tiles = editSheet(page).getByRole('group', { name: 'Category' }).getByRole('button');
  await tiles.nth(1).click();
  await expect(saveButton(page)).toBeEnabled();
  // The archived tile stays in place while another is chosen, and choosing it back is no change.
  await expect(tiles).toHaveText(['Groceries', 'Dining out', 'Transport']);
  await tiles.nth(2).click();
  await expect(tiles.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(saveButton(page)).toBeDisabled();
  await tiles.nth(0).click();
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$15\.00 in Groceries for Mar 11\s*Undo$/);
  const [after] = await storedExpenses(page);
  expect(after!.categoryId).not.toBe(before!.categoryId);
  expect(after).toEqual({ ...before!, categoryId: after!.categoryId });
  await expect(rows(page).nth(0)).toHaveAccessibleName('taxi, Groceries, $15.00');
  // The archived category is no longer anyone's: the add sheet hides it.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByRole('dialog', { name: 'Add expense' }).getByRole('group', { name: 'Tap a category to save' }).getByRole('button'))
    .toHaveText(['Groceries', 'Dining out']);
});

test('Save changes re-disables when the date or the note is changed and changed back', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-12', note: 'weekly shop' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await pickDate(page, '2027-03-10');
  await expect(saveButton(page)).toBeEnabled();
  await pickDate(page, '2027-03-12');
  await expect(editSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Fri, Mar 12');
  await expect(saveButton(page)).toBeDisabled();

  const note = page.getByLabel('Title');
  await note.fill('weekly shop and more');
  await note.press('Enter');
  await expect(saveButton(page)).toBeEnabled();
  // Spaces around the note do not count as a change: the saved note is trimmed.
  await page.getByLabel('Title').fill(' weekly shop ');
  await page.getByLabel('Title').press('Enter');
  await expect(saveButton(page)).toBeDisabled();
});

test('Undo after an edit into another month puts it back in its month, its list and both months\' totals', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-15' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-10' },
    ],
  });
  const before = await storedExpenses(page);
  await toHistory(page);
  await openRow(page, /Groceries/);
  await pickDate(page, '2027-02-10');
  await saveButton(page).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Groceries, $40.00');
  await expect(historyMain(page).getByRole('heading', { level: 2 })).toHaveText(['Mon, Mar 15', 'Wed, Mar 10']);
  // Focus goes to the restored row.
  await expect(rows(page).nth(0)).toBeFocused();
  await expect.poll(() => storedExpenses(page)).toEqual(before);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(historyMain(page).getByText('Nothing logged in February.')).toBeVisible();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$50.00 spent of $1,800.00');
});

test('Undo with nothing to land on puts focus on the screen heading', async ({ page }) => {
  await firstRun(page);
  await add(page, '40', 'Groceries');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('an entry dated into a later year stays reachable through Next month', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-15', note: 'weekly shop' }] });
  const h1 = page.getByRole('heading', { level: 1 });
  const next = page.getByRole('button', { name: 'Next month' });
  await toHistory(page);
  await expect(next).toBeDisabled();
  await openRow(page, /Groceries/);
  await pickDate(page, '2028-03-12');
  // A year other than this one is always named.
  await expect(editSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Sun, Mar 12, 2028');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Groceries for Mar 12, 2028\s*Undo$/);
  await expect(rows(page)).toHaveCount(0);
  await expect(next).toBeEnabled();

  // Home pages forward to it month by month.
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  for (let i = 0; i < 12; i++) {
    await expect(next).toBeEnabled();
    await next.click();
  }
  await expect(h1).toHaveText('March 2028');
  await expect(page.getByText('Upcoming month', { exact: true })).toBeVisible();
  await expect(page.getByText('days left')).toHaveCount(0);
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await expect(page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem')).toHaveText([/^weekly shop\s*Sun, Mar 12, 2028, Groceries\s*\$40\.00$/]);
  await expect(next).toBeDisabled();

  // History shows the same month, under a heading with the year.
  await toHistory(page);
  await expect(h1).toHaveText(/March 2028/);
  await expect(historyMain(page).getByRole('heading', { level: 2 })).toHaveText(['Sun, Mar 12, 2028']);
  await expect(next).toBeDisabled();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(h1).toHaveText(/February 2028/);
  await expect(next).toBeEnabled();
  await next.click();
  await expect(h1).toHaveText(/March 2028/);

  // Dated back to today, the entry leaves the future, and so does the view.
  await openRow(page, /Groceries/);
  await editSheet(page).getByRole('button', { name: /^Date:/ }).click();
  await editSheet(page).getByRole('button', { name: 'Today', exact: true }).click();
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Groceries\s*Undo$/);
  await expect(h1).toHaveText(/March 2027/);
  await expect(next).toBeDisabled();
  await expect(rows(page)).toHaveCount(1);
});

test('a future month whose last entry is deleted steps the view back to the current month', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 2500, category: 'Transport', date: '2027-05-02', note: 'train tickets' }] });
  const h1 = page.getByRole('heading', { level: 1 });
  const next = page.getByRole('button', { name: 'Next month' });
  await toHistory(page);
  await next.click();
  // April holds nothing, but the way to May runs through it.
  await expect(h1).toHaveText(/April 2027/);
  await expect(historyMain(page).getByText('Nothing logged in April.')).toBeVisible();
  await next.click();
  await expect(h1).toHaveText(/May 2027/);
  await expect(next).toBeDisabled();
  await openRow(page, /Transport/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Deleted \$25\.00 from Transport\s*Undo$/);
  await expect(h1).toHaveText(/March 2027/);
  await expect(next).toBeDisabled();
  // Undo brings the entry back; the view stays put, and Next month reaches May again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(next).toBeEnabled();
  await expect(h1).toHaveText(/March 2027/);
});

test('a long title wraps to two lines at most, with the color key centered on it', async ({ page }) => {
  await firstRun(page);
  const long = 'Split with friends after the concert, tip included, and the parking that took forever to find near the venue downtown, ok';
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17', note: long }] });
  const measure = (selector: string) => page.locator(selector).first().evaluate((el) => {
    const key = el.querySelector('.key')!.getBoundingClientRect();
    const name = (el.querySelector('.name') ?? el.querySelector('.text p'))!.getBoundingClientRect();
    const title = el.querySelector('.name')!;
    const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
    return { keyMid: key.top + key.height / 2, nameMid: name.top + name.height / 2, titleLines: Math.round(title.getBoundingClientRect().height / lineHeight) };
  });
  const home = await measure('.home .recent .entries li');
  expect(home.titleLines).toBe(2);
  expect(Math.abs(home.keyMid - home.nameMid)).toBeLessThanOrEqual(1);
  await toHistory(page);
  const history = await measure('.history .entry');
  expect(history.titleLines).toBe(2);
  expect(Math.abs(history.keyMid - history.nameMid)).toBeLessThanOrEqual(1);
  // The whole title still reaches a screen reader.
  await expect(rows(page).nth(0)).toHaveAccessibleName(`${long}, Groceries, $40.00`);
});

test('each day heads its own card of rows, and a row\'s name sits as far from the card\'s top with or without a note', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17', note: 'weekly shop' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-17' },
      { amountCents: 2500, category: 'Dining out', date: '2027-03-16' },
    ],
  });
  await toHistory(page);
  const day = (label: string) => page.locator('.history .day').filter({ has: page.getByRole('heading', { level: 2, name: label }) });
  const look = (label: string) => day(label).evaluate((el) => {
    const head = el.querySelector('h2')!;
    const card = el.querySelector('.card')!;
    const name = card.querySelector('.name')!.getBoundingClientRect();
    return {
      headInCard: card.contains(head),
      headAbove: head.getBoundingClientRect().bottom <= card.getBoundingClientRect().top,
      nameFromTop: Math.round(name.top - card.getBoundingClientRect().top),
      headInk: getComputedStyle(head).color,
    };
  });
  const today = await look('Today');
  const yesterday = await look('Yesterday');
  // The label is outside its card, above it, in the secondary ink.
  expect(today.headInCard).toBe(false);
  expect(today.headAbove).toBe(true);
  const ink2 = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--ink-2)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(today.headInk).toBe(ink2);
  // Today's first row has a note; yesterday's has none. The names sit at the same depth.
  expect(today.nameFromTop).toBe(yesterday.nameFromTop);
  // The day's total stays on the label's line, and a one-expense day shows none.
  await expect(day('Today').locator('.head .total')).toHaveText('$50.00');
  await expect(day('Yesterday').locator('.total')).toHaveCount(0);
});

test('the disabled Save changes is the neutral button, muted, set apart from the keypad', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await openRow(page, /Groceries/);
    await expect(saveButton(page)).toBeDisabled();
    const look = await saveButton(page).evaluate((el) => {
      const lum = (c: string) => {
        const [r, g, b] = c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const token = (name: string) => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = `var(${name})`;
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      };
      const style = getComputedStyle(el);
      const keys = [...document.querySelectorAll('.keypad button')];
      const key = getComputedStyle(keys[0]!);
      const keyRowGap = parseFloat(getComputedStyle(document.querySelector('.keypad')!).rowGap);
      const lastKey = keys[keys.length - 1]!.getBoundingClientRect();
      const row = el.closest('.actions')!;
      return {
        fill: style.backgroundColor, control: token('--control'), tonal: token('--accent-soft'),
        edgeShows: style.borderTopColor !== 'rgba(0, 0, 0, 0)' && style.borderTopColor !== style.backgroundColor && parseFloat(style.borderTopWidth) > 0,
        label: contrast(style.color, style.backgroundColor),
        keyLabel: contrast(key.color, key.backgroundColor),
        labelColor: style.color, keyColor: key.color,
        drop: el.getBoundingClientRect().top - lastKey.bottom, keyRowGap,
        hairline: parseFloat(getComputedStyle(row).borderTopWidth),
      };
    });
    // The neutral control fill, never the tonal buttons' tint, with no edge.
    expect(look.fill, scheme).toBe(look.control);
    expect(look.fill, scheme).not.toBe(look.tonal);
    expect(look.edgeShows, scheme).toBe(false);
    // A legible label, quieter than a key's.
    expect(look.label, scheme).toBeGreaterThanOrEqual(3);
    expect(look.labelColor, scheme).not.toBe(look.keyColor);
    expect(look.label, scheme).toBeLessThan(look.keyLabel);
    // Set apart from the keypad: at least twice the key-row gap, and a hairline above the row.
    expect(look.drop, scheme).toBeGreaterThanOrEqual(2 * look.keyRowGap);
    expect(look.hairline, scheme).toBeGreaterThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(editSheet(page)).toHaveCount(0);
  }
});

test('a double-dispatched Delete removes one entry and leaves one toast', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
    ],
  });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Delete');
    if (!(button instanceof HTMLButtonElement)) throw new Error('No Delete button');
    button.click();
    button.click();
  });
  await expect(page.getByRole('status')).toHaveText(/^Deleted \$40\.00 from Groceries\s*Undo$/);
  await expect(page.locator('.toast .body')).toHaveCount(1);
  await expect(rows(page)).toHaveCount(1);
  await expect(page).toHaveURL(/#\/history$/);
  expect(await storedExpenses(page)).toHaveLength(1);
  // One step back from History is Home: the sheet left one entry and took it back.
  await page.goBack();
  await expect(page.getByTestId('spent-line')).toHaveText('$10.00 spent of $1,800.00');
});

test('a double-dispatched Save changes saves once', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await typeAmount(page, '0');
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Save changes');
    if (!(button instanceof HTMLButtonElement)) throw new Error('No Save changes button');
    button.click();
    button.click();
  });
  await expect(page.getByRole('status')).toHaveText(/^Updated \$400\.00 in Groceries\s*Undo$/);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(editSheet(page)).toHaveCount(0);
  // One Undo is enough to put the original back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page).nth(0)).toHaveAccessibleName('Groceries, $40.00');
});

test('a failed save or delete keeps the edit sheet open and says so', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await typeAmount(page, '0');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    const del = IDBObjectStore.prototype.delete;
    (window as unknown as { restore: () => void }).restore = () => {
      IDBObjectStore.prototype.put = put;
      IDBObjectStore.prototype.delete = del;
    };
    IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    IDBObjectStore.prototype.delete = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  const alert = editSheet(page).getByRole('alert');
  await saveButton(page).click();
  await expect(alert).toHaveText('Could not save. Try again.');
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$400');
  await expect(page.locator('.toast')).toHaveText('');

  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(alert).toHaveText('Could not save. Try again.');
  await expect(editSheet(page)).toBeVisible();

  await page.evaluate(() => (window as unknown as { restore: () => void }).restore());
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$400\.00 in Groceries\s*Undo$/);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Groceries, $400.00');
});

test('a link to an expense that no longer exists closes cleanly', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Deleted');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).waitFor();
  await page.clock.runFor(6000);
  await expect(page.locator('.toast')).toHaveText('');
  // Forward goes back to the edit entry of the deleted expense.
  await page.goForward();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');

  // A pasted link to an expense that is gone.
  await page.goto('./#/history?sheet=edit&id=seed-expense-1');
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');
  await expect(historyMain(page).getByText('Nothing logged in March yet. Add your first expense.')).toBeVisible();
  // The Add button still opens its sheet afterwards.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByRole('dialog', { name: 'Add expense' })).toBeVisible();
});

test('a reload of an edit sheet whose expense has gone closes cleanly', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
    ],
  });
  await toHistory(page);
  await openRow(page, /Groceries/);
  // The record goes from storage behind the open sheet, as a delete elsewhere would leave it.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('budget-app');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction('expenses', 'readwrite');
    tx.objectStore('expenses').delete('seed-expense-1');
    await new Promise((resolve) => { tx.oncomplete = resolve; });
    db.close();
  });
  await page.reload();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');
  await expect(rows(page)).toHaveCount(1);
  // Back from History is Home: the closed sheet's entry did not stay behind.
  await page.goBack();
  await expect(page.getByTestId('spent-line')).toHaveText('$10.00 spent of $1,800.00');
});

test('back then forward reopens the edit sheet on the same entry', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17', note: 'snacks' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
    ],
  });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await page.goBack();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/history\?sheet=edit&id=seed-expense-1$/);
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  await expect(editSheet(page).getByLabel('Title')).toHaveValue('snacks');
});

test('a hash-only link to an entry opens its edit sheet', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await page.evaluate(() => { location.hash = '#/history?sheet=edit&id=seed-expense-1'; });
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  // Closing it goes back to History, never out of the app.
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
});

test('a row tapped while an Undo is in flight opens on the restored entry, and a later save keeps it', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await slowWrites(page);
  await openRow(page, /Groceries/);
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(page, '25');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$25\.00 in Groceries\s*Undo$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  // The row, tapped before the Undo lands.
  await rows(page).nth(0).click();
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  await page.getByLabel('Title').fill('refund');
  await page.getByLabel('Title').press('Enter');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$40\.00 in Groceries\s*Undo$/);
  await expect.poll(() => storedExpenses(page)).toEqual([{ ...before[0]!, note: 'refund' }]);
});

test('a save in flight when its sheet closes is what the row reopens on, with no toast over the sheet', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await slowWrites(page);
  await openRow(page, /Groceries/);
  await typeAmount(page, '1');
  await saveButton(page).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await rows(page).nth(0).click();
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$401');
  // The first save has landed by now; its toast never shows over the open sheet.
  await page.clock.runFor(100);
  await expect(page.locator('.toast')).toHaveText('');
  await page.getByLabel('Title').fill('two items');
  await page.getByLabel('Title').press('Enter');
  await expect(page.locator('.toast')).toHaveText('');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$401\.00 in Groceries\s*Undo$/);
  await expect.poll(() => storedExpenses(page)).toEqual([{ ...before[0]!, amountCents: 40100, note: 'two items' }]);
});

/** Saves $401 on the Groceries entry with writes slowed, closes the sheet, and goes forward to reopen it. */
async function saveThenForward(page: Page) {
  await slowWrites(page);
  await openRow(page, /Groceries/);
  await typeAmount(page, '1');
  await saveButton(page).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
}
async function addNote(page: Page, note: string) {
  await page.getByLabel('Title').fill(note);
  await page.getByLabel('Title').press('Enter');
}

test('a sheet reopened by forward, saved before an earlier save lands, keeps that save', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await saveThenForward(page);
  // Forward does not wait for the write, so the sheet shows the amount from before the save.
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  await addNote(page, 'two items');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$401\.00 in Groceries\s*Undo$/);
  await expect.poll(() => storedExpenses(page)).toEqual([{ ...before[0]!, amountCents: 40100, note: 'two items' }]);
});

test('a sheet reopened by forward, saved after an earlier save lands, changes only what was changed', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  const before = await storedExpenses(page);
  await toHistory(page);
  await saveThenForward(page);
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  // The first save lands, in storage and in memory, while the stale sheet is open.
  await expect.poll(() => storedExpenses(page)).toEqual([{ ...before[0]!, amountCents: 40100 }]);
  await page.clock.runFor(3200);
  await addNote(page, 'two items');
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$401\.00 in Groceries\s*Undo$/);
  await expect.poll(() => storedExpenses(page)).toEqual([{ ...before[0]!, amountCents: 40100, note: 'two items' }]);
});

test('saving an entry deleted meanwhile closes the sheet and says so', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
    ],
  });
  await toHistory(page);
  await slowWrites(page);
  await openRow(page, /Groceries/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  // Forward reopens the entry while its delete is still in flight.
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
  await typeAmount(page, '1');
  await saveButton(page).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('status')).toHaveText('That expense was deleted.');
  await expect(page.getByRole('status').getByRole('button')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  expect(await storedExpenses(page)).toHaveLength(1);
});

test('a row tapped while a write is in flight shows it is opening, and a later tap replaces it', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 1000, category: 'Transport', date: '2027-03-16' },
      { amountCents: 500, category: 'Dining out', date: '2027-03-15' },
    ],
  });
  await toHistory(page);
  await slowWrites(page);
  await openRow(page, /Groceries/);
  await typeAmount(page, '1');
  await saveButton(page).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  const transport = rows(page).filter({ hasText: 'Transport' });
  const dining = rows(page).filter({ hasText: 'Dining out' });
  await transport.click();
  await expect(transport).toHaveAttribute('aria-busy', 'true');
  await dining.click();
  await expect(dining).toHaveAttribute('aria-busy', 'true');
  await expect(transport).not.toHaveAttribute('aria-busy', 'true');
  // Once the write lands, the sheet opens on the row tapped last.
  await expect(editSheet(page)).toBeVisible();
  await expect(page).toHaveURL(/sheet=edit&id=seed-expense-3$/);
  await expect(page.getByTestId('sheet-amount')).toHaveText('$5');
  await expect(historyMain(page).locator('[aria-busy="true"]')).toHaveCount(0);
});

test('Home and History share the viewed month', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/February 2027/);
  await toHistory(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/February 2027/);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/January 2027/);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('January 2027');
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('March 2027');
  await toHistory(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/March 2027/);
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
});

const SEVEN = ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets'];
const TWELVE = [...SEVEN, 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions'];

for (const [width, height] of [[393, 852], [402, 874]] as const) {
  for (const categories of [SEVEN, TWELVE]) {
    test(`the edit sheet keeps the keypad and its buttons on screen at ${width}x${height} with ${categories.length} categories`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await firstRun(page, '1800', SEVEN);
      await seed(page, {
        extraCategories: categories.slice(7),
        expenses: [{ amountCents: 6412, category: 'Groceries', date: '2027-03-12', note: 'weekly shop' }],
      });
      await toHistory(page);
      await openRow(page, /Groceries/);
      for (const name of ['Backspace', 'Save changes', 'Delete']) {
        const box = (await editSheet(page).getByRole('button', { name, exact: true }).boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(box.height).toBeGreaterThanOrEqual(48);
      }
      const panel = page.locator('.sheet .panel');
      expect(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    });
  }
}

test('at 360x640 the edit sheet scrolls to its buttons and stays usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page, '1800', SEVEN);
  await seed(page, { expenses: [{ amountCents: 6412, category: 'Groceries', date: '2027-03-12', note: 'weekly shop' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  await expect(page.getByTestId('sheet-amount')).toBeInViewport({ ratio: 1 });
  await editSheet(page).getByRole('button', { name: 'Fun', exact: true }).click();
  await saveButton(page).scrollIntoViewIfNeeded();
  await expect(saveButton(page)).toBeInViewport({ ratio: 1 });
  await saveButton(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated \$64\.12 in Fun for Mar 12\s*Undo$/);
});

test('a sheet reopened by forward at once after Escape still closes', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  await toHistory(page);
  await openRow(page, /Groceries/);
  // Escape starts a back; a forward follows at once from the back's own popstate, before the app
  // has rendered "no sheet". The test waits for the forward to land before going on.
  await page.evaluate(() => {
    const w = window as unknown as { reopened?: boolean };
    window.addEventListener('popstate', () => {
      history.forward();
      window.addEventListener('popstate', () => { w.reopened = true; }, { once: true });
    }, { once: true });
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as unknown as { reopened?: boolean }).reopened === true);
  await expect(page).toHaveURL(/sheet=edit/);
  await expect(editSheet(page)).toBeVisible();
  await editSheet(page).evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
});
