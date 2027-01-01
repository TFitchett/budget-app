import { expect, test, type Page } from '@playwright/test';
import { firstRun, seed, slowWrites, storedSweeps, typeAmount, typeTitle } from './helpers';

test('a sweep adds to the tallies and leaves the bucket alone', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: /Savings/ }).click();
  await page.getByRole('button', { name: 'Add sweep' }).click();
  await typeAmount(page, '400');
  await page.getByRole('button', { name: 'Save sweep' }).click();
  await expect(page.getByTestId('saved-month')).toHaveText('$400.00');
  await expect(page.getByTestId('saved-year')).toHaveText('$400.00');
  await expect(page.getByTestId('saved-all')).toHaveText('$400.00');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByRole('link', { name: /Savings/ })).toContainText('$400.00');
});

// Additions to the plan's test.

const savingsMain = (page: Page) => page.locator('main.savings');
/** Every sweep row, in screen order. */
const rows = (page: Page) => savingsMain(page).getByRole('list').getByRole('button');
const addSheet = (page: Page) => page.getByRole('dialog', { name: 'Add sweep' });
const editSheet = (page: Page) => page.getByRole('dialog', { name: 'Edit sweep' });
const addSweepButton = (page: Page) => page.getByRole('button', { name: 'Add sweep' });
const saveSweep = (page: Page) => addSheet(page).getByRole('button', { name: 'Save sweep' });
const saveChanges = (page: Page) => editSheet(page).getByRole('button', { name: 'Save changes' });
const homeCard = (page: Page) => page.getByRole('link', { name: /^Savings/ });
/** A year's card, found by its heading. */
const yearCard = (page: Page, year: string) =>
  savingsMain(page).locator('section').filter({ has: page.getByRole('heading', { level: 2, name: year, exact: true }) });

async function toSavings(page: Page) {
  await homeCard(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Savings' })).toBeVisible();
}
/** Waits for a sheet's slide-up to end, since the test clock does not drive CSS animations. */
async function settled(page: Page) {
  await page.getByRole('dialog').evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
}
async function openRow(page: Page, name: RegExp | string) {
  await savingsMain(page).getByRole('list').getByRole('button', { name }).click();
  await settled(page);
}
/** Sets the open sheet's date as the phone's picker does: value, then input and change. */
async function pickDate(page: Page, date: string) {
  await page.getByRole('dialog').getByRole('button', { name: /^Date:/ }).click();
  await page.getByLabel('Pick a date').evaluate((el: HTMLInputElement, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, date);
}
async function expectTallies(page: Page, month: string, year: string, all: string) {
  await expect(page.getByTestId('saved-month')).toHaveText(month);
  await expect(page.getByTestId('saved-year')).toHaveText(year);
  await expect(page.getByTestId('saved-all')).toHaveText(all);
}

const FOUR_SWEEPS = [
  { amountCents: 25000, date: '2026-12-31', note: 'opening balance' },
  { amountCents: 40000, date: '2027-01-29', note: 'monthly sweep' },
  { amountCents: 40000, date: '2027-02-26' },
  { amountCents: 40000, date: '2027-03-05', note: 'monthly sweep' },
];

test('three tallies, then the sweeps newest first, grouped by year', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: FOUR_SWEEPS });
  await toSavings(page);
  await expectTallies(page, '$400.00', '$1,200.00', '$1,450.00');
  await expect(savingsMain(page).getByText('Saved in March', { exact: true })).toBeVisible();
  await expect(savingsMain(page).getByText('Saved in 2027', { exact: true })).toBeVisible();
  await expect(savingsMain(page).getByText('Saved all time', { exact: true })).toBeVisible();
  await expect(addSweepButton(page)).toBeVisible();

  await expect(savingsMain(page).getByRole('heading', { level: 2 })).toHaveText(['2027', '2026']);
  const names = await rows(page).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(names).toEqual([
    'Mar 5, monthly sweep, $400.00',
    'Feb 26, $400.00',
    'Jan 29, monthly sweep, $400.00',
    'Dec 31, opening balance, $250.00',
  ]);
  await expect(rows(page).nth(0)).toHaveText(/^Mar 5\s*monthly sweep\s*\$400\.00$/);
  await expect(rows(page).nth(1)).toHaveText(/^Feb 26\s*\$400\.00$/);
  // Each year is a card under its own heading, with that year's total when it holds more than one
  // sweep. The cards are not landmarks.
  await expect(savingsMain(page).getByRole('region')).toHaveCount(0);
  const y2026 = yearCard(page, '2026');
  await expect(y2026.getByRole('button')).toHaveCount(1);
  await expect(y2026).toHaveText(/^2026\s*Dec 31\s*opening balance\s*\$250\.00$/);
  await expect(yearCard(page, '2027')).toHaveText(/^2027\s*Total \$1,200\.00\s*Mar 5/);
  // Each tally's label is tied to its value, and the year total reads as a total.
  const tallies = savingsMain(page).locator('dl');
  await expect(tallies.locator('dt')).toHaveText(['Saved all time', 'Saved in March', 'Saved in 2027']);
  await expect(tallies.locator('dd')).toHaveText(['$1,450.00', '$400.00', '$1,200.00']);
  await expect(yearCard(page, '2027').locator('.total .vh')).toHaveText('Total');
  for (const row of await rows(page).all()) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  }
  // Savings sits inside Home's section of the tab bar.
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('heading', { level: 1, name: 'Savings' })).toHaveAttribute('tabindex', '-1');
});

test('a sweep never changes the left figure or the spent line', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-10' }],
    sweeps: [{ amountCents: 40000, date: '2027-03-05' }],
  });
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await toSavings(page);
  await addSweepButton(page).click();
  await typeAmount(page, '300');
  await saveSweep(page).click();
  await expectTallies(page, '$700.00', '$700.00', '$700.00');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await expect(homeCard(page)).toContainText('Saved in March$700.00');
});

test('the add sheet has the amount, the date and note chips, and no categories', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await expect(addSheet(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/savings\?sheet=sweep$/);
  await expect(addSheet(page).getByRole('heading', { name: 'Add sweep' })).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$0');
  await expect(addSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Today');
  await expect(addSheet(page).getByRole('button', { name: 'Add note' })).toBeVisible();
  await expect(addSheet(page).getByRole('group', { name: 'Keypad' }).getByRole('button')).toHaveCount(12);
  await expect(addSheet(page).getByRole('group')).toHaveCount(1);
  await expect(addSheet(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await expect(addSheet(page).getByRole('button', { name: /^Save/ })).toHaveText(['Save sweep']);
});

test('Save sweep waits for an amount above zero', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await expect(saveSweep(page)).toBeDisabled();
  await typeAmount(page, '0');
  await expect(saveSweep(page)).toBeDisabled();
  await typeAmount(page, '.00');
  await expect(saveSweep(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(page, '5');
  await expect(saveSweep(page)).toBeEnabled();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(saveSweep(page)).toBeDisabled();
  expect(await storedSweeps(page)).toEqual([]);
});

test('a sweep dated yesterday with a note saves trimmed and names the date', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await typeAmount(page, '400');
  await addSheet(page).getByRole('button', { name: /^Date:/ }).click();
  await addSheet(page).getByRole('button', { name: 'Yesterday', exact: true }).click();
  await addSheet(page).getByRole('button', { name: 'Add note' }).click();
  const note = page.getByLabel('Note');
  await expect(note).toBeFocused();
  await expect(note).toHaveAttribute('maxlength', '140');
  await note.fill('  monthly sweep  ');
  await note.press('Enter');
  await expect(addSheet(page)).toBeVisible();
  await saveSweep(page).click();
  await expect(addSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('status')).toHaveText(/^Saved \$400\.00 to savings for yesterday\s*Undo$/);
  await expect(addSweepButton(page)).toBeFocused();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Mar 16, monthly sweep, $400.00');
  const stored = await storedSweeps(page);
  expect(stored).toEqual([{ id: expect.any(String), amountCents: 40000, date: '2027-03-16', note: 'monthly sweep', createdAt: expect.any(Number) }]);

  // Dated today, the toast names no date; Undo takes the sweep back from storage too.
  await addSweepButton(page).click();
  await typeAmount(page, '25');
  await saveSweep(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Saved \$25\.00 to savings\s*Undo$/);
  await expectTallies(page, '$425.00', '$425.00', '$425.00');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expectTallies(page, '$400.00', '$400.00', '$400.00');
  await expect.poll(() => storedSweeps(page)).toEqual(stored);
});

test('an edit to the amount updates the tallies and the Home card, and Undo restores it', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: FOUR_SWEEPS });
  const before = await storedSweeps(page);
  await toSavings(page);
  await openRow(page, 'Mar 5, monthly sweep, $400.00');
  await expect(page).toHaveURL(/#\/savings\?sheet=sweep-edit&id=seed-sweep-4$/);
  await expect(editSheet(page).getByRole('heading', { name: 'Edit sweep' })).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$400');
  await expect(editSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Fri, Mar 5');
  await expect(editSheet(page).getByRole('button', { name: /^Note:/ })).toHaveAccessibleName('Note: monthly sweep');
  await expect(editSheet(page).getByRole('button', { name: 'Delete' })).toBeVisible();
  await expect(saveChanges(page)).toBeDisabled();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(saveChanges(page)).toBeDisabled();
  await typeAmount(page, '450');
  await expect(saveChanges(page)).toBeEnabled();
  await saveChanges(page).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$450\.00 sweep for Mar 5\s*Undo$/);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Mar 5, monthly sweep, $450.00');
  await expect(rows(page).nth(0)).toBeFocused();
  await expectTallies(page, '$450.00', '$1,250.00', '$1,500.00');
  expect(await storedSweeps(page)).toEqual(before.map((s) => (s.id === 'seed-sweep-4' ? { ...s, amountCents: 45000 } : s)));

  await page.getByRole('button', { name: 'Undo' }).click();
  await expectTallies(page, '$400.00', '$1,200.00', '$1,450.00');
  await expect.poll(() => storedSweeps(page)).toEqual(before);

  // Edit again and keep it: the Home card follows.
  await openRow(page, /Mar 5/);
  await typeAmount(page, '0');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$4,000\.00 sweep for Mar 5\s*Undo$/);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(homeCard(page)).toContainText('Saved in March$4,000.00');
  await expect(homeCard(page)).toContainText('Saved in 2027$4,800.00');
});

test('an edit into another year moves the sweep to that year and out of this year\'s tallies', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    sweeps: [
      { amountCents: 25000, date: '2026-12-31' },
      { amountCents: 40000, date: '2027-03-05', note: 'monthly sweep' },
    ],
  });
  await toSavings(page);
  await expect(savingsMain(page).getByRole('heading', { level: 2 })).toHaveText(['2027', '2026']);
  await openRow(page, /Mar 5/);
  await pickDate(page, '2026-11-30');
  // A year other than this one is named.
  await expect(editSheet(page).getByRole('button', { name: /^Date:/ })).toHaveAccessibleName('Date: Mon, Nov 30, 2026');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$400\.00 sweep for Nov 30, 2026\s*Undo$/);
  await expect(savingsMain(page).getByRole('heading', { level: 2 })).toHaveText(['2026']);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Dec 31, $250.00');
  await expect(rows(page).nth(1)).toHaveAccessibleName('Nov 30, monthly sweep, $400.00');
  // The row moved, and focus followed it.
  await expect(rows(page).nth(1)).toBeFocused();
  await expectTallies(page, '$0.00', '$0.00', '$650.00');
  await expect(yearCard(page, '2026')).toContainText('$650.00');
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(homeCard(page)).toContainText('Saved in March$0.00');
  await expect(homeCard(page)).toContainText('Saved in 2027$0.00');
});

test('a deleted sweep leaves the tallies, and Undo brings back the same record', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await typeAmount(page, '400');
  await saveSweep(page).click();
  const before = await storedSweeps(page);
  expect(before).toHaveLength(1);

  await openRow(page, /Mar 17/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(/^Deleted a \$400\.00 sweep\s*Undo$/);
  // The row is gone, so focus goes to the Savings heading.
  await expect(page.getByRole('heading', { level: 1, name: 'Savings' })).toBeFocused();
  await expectTallies(page, '$0.00', '$0.00', '$0.00');
  expect(await storedSweeps(page)).toEqual([]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(1);
  await expectTallies(page, '$400.00', '$400.00', '$400.00');
  await expect.poll(() => storedSweeps(page)).toEqual(before);
  // The toast took its Undo button away; focus lands on the restored row.
  await expect(rows(page).nth(0)).toBeFocused();

  // Deleted for good, the Home card drops it too.
  await openRow(page, /Mar 17/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(rows(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(homeCard(page)).toContainText('Saved in March$0.00');
  await expect(homeCard(page)).toContainText('Saved in 2027$0.00');
});

test('a double-dispatched Save sweep saves one sweep', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await typeAmount(page, '400');
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Save sweep');
    if (!(button instanceof HTMLButtonElement)) throw new Error('No Save sweep button');
    button.click();
    button.click();
  });
  await expect(page.getByRole('status')).toHaveText(/^Saved \$400\.00 to savings\s*Undo$/);
  await expect(page.locator('.toast .body')).toHaveCount(1);
  await expect(rows(page)).toHaveCount(1);
  expect(await storedSweeps(page)).toHaveLength(1);
  await expectTallies(page, '$400.00', '$400.00', '$400.00');
  await expect(page).toHaveURL(/#\/savings$/);
});

test('a double-dispatched Delete removes one sweep', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }, { amountCents: 10000, date: '2027-02-05' }] });
  await toSavings(page);
  await openRow(page, /Mar 5/);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Delete');
    if (!(button instanceof HTMLButtonElement)) throw new Error('No Delete button');
    button.click();
    button.click();
  });
  await expect(page.getByRole('status')).toHaveText(/^Deleted a \$400\.00 sweep\s*Undo$/);
  await expect(rows(page)).toHaveCount(1);
  expect(await storedSweeps(page)).toHaveLength(1);
  // One step back from Savings is Home: the sheet left one entry and took it back.
  await page.goBack();
  await expect(page.getByTestId('left-figure')).toBeVisible();
});

test('a failed save or delete keeps the sweep sheet open and says so', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }] });
  await toSavings(page);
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

  await addSweepButton(page).click();
  await typeAmount(page, '250');
  await saveSweep(page).click();
  const addAlert = addSheet(page).getByRole('alert');
  await expect(addAlert).toHaveText('Could not save. Try again.');
  await expect(addAlert.locator('svg')).toHaveCount(1);
  await expect(addSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$250');
  await expect(page.locator('.toast')).toHaveText('');
  // The next key press clears the line.
  await typeAmount(page, '0');
  await expect(addAlert).toHaveCount(0);
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.keyboard.press('Escape');
  await expect(addSheet(page)).toHaveCount(0);

  await openRow(page, /Mar 5/);
  await typeAmount(page, '0');
  const editAlert = editSheet(page).getByRole('alert');
  await saveChanges(page).click();
  await expect(editAlert).toHaveText('Could not save. Try again.');
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$4,000');
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editAlert).toHaveText('Could not save. Try again.');
  await expect(editSheet(page)).toBeVisible();
  await expect(page.locator('.toast')).toHaveText('');

  await page.evaluate(() => (window as unknown as { restore: () => void }).restore());
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$4,000\.00 sweep for Mar 5\s*Undo$/);
  await expect(rows(page).nth(0)).toHaveAccessibleName('Mar 5, $4,000.00');
});

test('with no sweeps the list says how to start', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await expectTallies(page, '$0.00', '$0.00', '$0.00');
  await expect(rows(page)).toHaveCount(0);
  await expect(savingsMain(page).getByText('No sweeps yet. Add one each time you move money into savings.', { exact: true })).toBeVisible();
  await expect(savingsMain(page).getByText('To count money you saved before, add one sweep with that amount.', { exact: true })).toBeVisible();
});

test('Escape, the back button and Close shut the sweep sheet, save nothing and return focus', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await addSweepButton(page).click();
  await expect(addSheet(page)).toBeFocused();
  await typeAmount(page, '12');
  await page.keyboard.press('Escape');
  await expect(addSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(addSweepButton(page)).toBeFocused();

  await addSweepButton(page).click();
  await typeAmount(page, '12');
  await page.goBack();
  await expect(addSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(addSweepButton(page)).toBeFocused();

  await addSweepButton(page).click();
  await addSheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(addSheet(page)).toHaveCount(0);
  await expect(addSweepButton(page)).toBeFocused();
  expect(await storedSweeps(page)).toEqual([]);
  // One step back from Savings is Home: no sheet entry stayed behind.
  await page.goBack();
  await expect(page.getByTestId('left-figure')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the back control returns to Home', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Savings' })).toBeFocused();
  const back = page.getByRole('button', { name: 'Back to Home' });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await back.click();
  // The app's first entry is the start page with no hash, which is Home.
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^(#\/)?$/);
  await expect(page.getByTestId('left-figure')).toBeVisible();
  // It went back a step rather than adding one: Savings is ahead again.
  await page.goForward();
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(savingsMain(page)).toBeVisible();

  // Opened from a pasted link (an entry with no state), it replaces itself with Home, so it never
  // steps out of the app and the history does not grow.
  await page.evaluate(() => history.replaceState(null, '', '#/savings'));
  const length = await page.evaluate(() => history.length);
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByTestId('left-figure')).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(length);
});

test('a link to a sweep that no longer exists closes cleanly', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }] });
  await toSavings(page);
  await openRow(page, /Mar 5/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editSheet(page)).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).waitFor();
  await page.clock.runFor(6000);
  await expect(page.locator('.toast')).toHaveText('');
  // Forward goes back to the edit entry of the deleted sweep.
  await page.goForward();
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');

  // A pasted link to a sweep that is gone.
  await page.goto('./#/savings?sheet=sweep-edit&id=seed-sweep-1');
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');
  await expect(savingsMain(page).getByText(/^No sweeps yet/)).toBeVisible();
  // Add sweep still opens its sheet afterwards.
  await addSweepButton(page).click();
  await expect(addSheet(page)).toBeVisible();
});

test('back then forward reopens the sweep edit sheet on the same sweep', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05', note: 'monthly sweep' }, { amountCents: 10000, date: '2027-02-05' }] });
  await toSavings(page);
  await openRow(page, /Mar 5/);
  await page.goBack();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/savings\?sheet=sweep-edit&id=seed-sweep-1$/);
  await expect(page.getByTestId('sheet-amount')).toHaveText('$400');
  await expect(editSheet(page).getByRole('button', { name: /^Note:/ })).toHaveAccessibleName('Note: monthly sweep');
});

test('a hash-only link to a sweep opens its edit sheet', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }] });
  await toSavings(page);
  await page.evaluate(() => { location.hash = '#/savings?sheet=sweep-edit&id=seed-sweep-1'; });
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$400');
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(rows(page).nth(0)).toBeFocused();
});

test('a sweep row tapped while an Undo is in flight opens on the restored sweep, and a later save keeps it', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }] });
  const before = await storedSweeps(page);
  await toSavings(page);
  await slowWrites(page);
  await openRow(page, /Mar 5/);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(page, '250');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$250\.00 sweep for Mar 5\s*Undo$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  // The row, tapped before the Undo lands.
  await rows(page).nth(0).click();
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$400');
  await editSheet(page).getByRole('button', { name: 'Add note' }).click();
  await page.getByLabel('Note').fill('bonus month');
  await page.getByLabel('Note').press('Enter');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$400\.00 sweep for Mar 5\s*Undo$/);
  await expect.poll(() => storedSweeps(page)).toEqual([{ ...before[0]!, note: 'bonus month' }]);
});

test('a sweep save in flight when its sheet closes is what the row reopens on, with no toast over the sheet', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 4000, date: '2027-03-05' }] });
  const before = await storedSweeps(page);
  await toSavings(page);
  await slowWrites(page);
  await openRow(page, /Mar 5/);
  await typeAmount(page, '1');
  await saveChanges(page).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await rows(page).nth(0).click();
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$401');
  await page.clock.runFor(100);
  await expect(page.locator('.toast')).toHaveText('');
  await editSheet(page).getByRole('button', { name: 'Add note' }).click();
  await page.getByLabel('Note').fill('top-up');
  await page.getByLabel('Note').press('Enter');
  await expect(page.locator('.toast')).toHaveText('');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$401\.00 sweep for Mar 5\s*Undo$/);
  await expect.poll(() => storedSweeps(page)).toEqual([{ ...before[0]!, amountCents: 40100, note: 'top-up' }]);
});

test('a sweep sheet reopened by forward, saved before an earlier save lands, keeps that save', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 4000, date: '2027-03-05' }] });
  const before = await storedSweeps(page);
  await toSavings(page);
  await slowWrites(page);
  await openRow(page, /Mar 5/);
  await typeAmount(page, '1');
  await saveChanges(page).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  await editSheet(page).getByRole('button', { name: 'Add note' }).click();
  await page.getByLabel('Note').fill('top-up');
  await page.getByLabel('Note').press('Enter');
  await saveChanges(page).click();
  await expect(page.getByRole('status')).toHaveText(/^Updated a \$401\.00 sweep for Mar 5\s*Undo$/);
  await expect.poll(() => storedSweeps(page)).toEqual([{ ...before[0]!, amountCents: 40100, note: 'top-up' }]);
});

test('deleting a sweep deleted meanwhile closes the sheet and says so', async ({ page }) => {
  await firstRun(page);
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }, { amountCents: 10000, date: '2027-02-05' }] });
  await toSavings(page);
  await slowWrites(page);
  await openRow(page, /Mar 5/);
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await page.keyboard.press('Escape');
  await expect(editSheet(page)).toHaveCount(0);
  await page.goForward();
  await expect(editSheet(page)).toBeVisible();
  await editSheet(page).getByRole('button', { name: 'Delete' }).click();
  await expect(editSheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('status')).toHaveText('That sweep was deleted.');
  await expect(page.getByRole('status').getByRole('button')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  expect(await storedSweeps(page)).toHaveLength(1);
});

test('sweep sheets show only on Savings, and expense edit sheets only on History and Home', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }],
    sweeps: [{ amountCents: 40000, date: '2027-03-05' }],
  });
  const go = (hash: string) => page.evaluate((h) => { location.hash = h; }, hash);
  await page.getByRole('link', { name: 'History', exact: true }).click();
  for (const hash of ['#/history?sheet=sweep-edit&id=seed-sweep-1', '#/history?sheet=sweep']) {
    await go(hash);
    await expect(page).toHaveURL(/#\/history$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await toSavingsByLink(page);
  await go('#/savings?sheet=edit&id=seed-expense-1');
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.toast')).toHaveText('');
  // Where they belong, the same links open.
  await go('#/savings?sheet=sweep-edit&id=seed-sweep-1');
  await expect(editSheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await go('#/?sheet=edit&id=seed-expense-1');
  await expect(page.getByRole('dialog', { name: 'Edit expense' })).toBeVisible();
});
async function toSavingsByLink(page: Page) {
  await page.evaluate(() => { location.hash = '#/savings'; });
  await expect(savingsMain(page)).toBeVisible();
}

test('the Add expense button works from Savings and leaves Savings behind', async ({ page }) => {
  await firstRun(page);
  await toSavings(page);
  const addExpense = page.getByRole('button', { name: 'Add expense' });
  const expenseSheet = page.getByRole('dialog', { name: 'Add expense' });
  await addExpense.click();
  await expect(expenseSheet).toBeVisible();
  await expect(page).toHaveURL(/#\/savings\?sheet=add$/);
  await page.keyboard.press('Escape');
  await expect(expenseSheet).toHaveCount(0);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(savingsMain(page)).toBeVisible();
  await expect(addExpense).toBeFocused();

  await addExpense.click();
  await typeAmount(page, '12');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(/^Added \$12\.00 to Groceries\s*Undo$/);
  await expect(page).toHaveURL(/#\/savings$/);
  await expect(savingsMain(page)).toBeVisible();
  // An expense is not a sweep.
  await expectTallies(page, '$0.00', '$0.00', '$0.00');
});

test('a long sweep note wraps to two lines at most', async ({ page }) => {
  await firstRun(page);
  const long = 'Moved the bonus and the refund from the insurance claim into the high-yield account before the rate change, ok';
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05', note: long }] });
  await toSavings(page);
  const lines = await savingsMain(page).locator('.sweep .sub').evaluate((el) =>
    Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  expect(lines).toBe(2);
  await expect(rows(page).nth(0)).toHaveAccessibleName(`Mar 5, ${long}, $400.00`);
});
