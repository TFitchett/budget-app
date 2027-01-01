import { expect, test, type Page } from '@playwright/test';
import { firstRun, seed, storedExpenses, typeAmount, typeTitle } from './helpers';

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Add expense' });
const addButton = (page: Page) => page.getByRole('button', { name: 'Add expense' });

test('logging an expense takes the Add tap, the amount, a title and one category tap', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '12.50');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Dining out', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Added $12.50 to Dining out');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,787.50');
  await expect(page.getByTestId('spent-line')).toHaveText('$12.50 spent of $1,800.00');
});

test('a reload never brings a sheet back: the app opens on the screen under it', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }] });
  // The add sheet, half typed.
  await addButton(page).click();
  await typeAmount(page, '12');
  await expect(page).toHaveURL(/sheet=add/);
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
  await expect(page).not.toHaveURL(/sheet=/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // An edit sheet on a record that still exists.
  await page.getByRole('link', { name: 'History' }).click();
  await page.locator('main.history').getByRole('button', { name: /Groceries/ }).click();
  await expect(page.getByRole('dialog', { name: 'Edit expense' })).toBeVisible();
  await page.reload();
  await expect(page.locator('main.history')).toBeVisible();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Back is Home: the sheet's entry did not stay behind as a second History.
  await page.goBack();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
  // A sheet link opened cold, as a saved link would be, opens its screen too.
  await page.goto('about:blank');
  await page.goto('./#/history?sheet=edit&id=seed-expense-1');
  await expect(page.locator('main.history')).toBeVisible();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on a small phone with many categories the tiles show a part row of keys, scroll by rows, and a tap on the part row saves', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions']);
  await addButton(page).click();
  await typeAmount(page, '12.50');
  await typeTitle(page);
  const grid = sheet(page).getByRole('group', { name: 'Tap a category to save' });
  const tile = sheet(page).getByRole('button', { name: 'Personal care', exact: true });
  const cut = await grid.evaluate((el) => {
    const edge = el.getBoundingClientRect().bottom;
    const third = [...el.querySelectorAll<HTMLElement>('.tile')].slice(8);
    return {
      snap: getComputedStyle(el).scrollSnapType,
      scrolls: el.scrollHeight > el.clientHeight,
      // Every key of the third row shows whole; every name in it starts below the edge.
      keysShow: third.every((t) => t.querySelector('.key')!.getBoundingClientRect().bottom <= edge),
      namesHidden: third.every((t) => t.querySelector('.name')!.getBoundingClientRect().top >= edge),
      edge, top: third[0]!.getBoundingClientRect().top,
    };
  });
  expect(cut.snap).toContain('y');
  expect(cut.scrolls).toBe(true);
  // The edge cuts the third row under its keys: never through a name.
  expect(cut.keysShow).toBe(true);
  expect(cut.namesHidden).toBe(true);
  // A tap on the half that shows is a tap on the tile: it saves, with no scroll first.
  const box = (await tile.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, (cut.top + cut.edge) / 2);
  await expect(page.getByRole('status')).toContainText('Added $12.50 to Personal care');
});

test('category tiles wait for an amount and a title, and the sheet says what is missing', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  const tile = page.getByRole('button', { name: 'Groceries', exact: true });
  const title = sheet(page).getByLabel('Title');
  await expect(title).toHaveAttribute('aria-required', 'true');
  await expect(tile).toBeDisabled();
  await typeAmount(page, '7');
  await expect(tile).toBeDisabled();
  await expect(sheet(page).getByText('Add a title, then tap a category')).toBeVisible();
  // Spaces are no title.
  await title.fill('   ');
  await expect(tile).toBeDisabled();
  await title.fill('Milk');
  await expect(tile).toBeEnabled();
  await expect(sheet(page).getByText('Tap a category to save')).toBeVisible();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(tile).toBeDisabled();
  await typeAmount(page, '7');
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
  await tile.click();
  expect((await storedExpenses(page)).map((e) => e.note)).toEqual(['Milk']);
});

test('Undo takes the entry back', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  // The undo reached storage, not only memory.
  await page.reload();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem')).toHaveCount(0);
});

test('the toast leaves after 5 seconds', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '5');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.clock.runFor(4900);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.clock.runFor(200);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('an expense can be for yesterday', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '18.40');
  await page.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('button', { name: 'Yesterday' }).click();
  await typeTitle(page, 'lunch');
  await page.getByRole('button', { name: 'Dining out', exact: true }).click();
  await page.getByRole('link', { name: 'History' }).click();
  // The toast also says "for yesterday", so read the History list only.
  const list = page.locator('main.history');
  await expect(list.getByText('Yesterday')).toBeVisible();
  await expect(list.getByText('lunch')).toBeVisible();
});

// Additions to the plan's tests.

test('a double tap on a category tile saves one entry', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  // Two clicks in one task, before any re-render can close the sheet.
  await page.evaluate(() => {
    const tile = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === 'Groceries');
    if (!(tile instanceof HTMLButtonElement)) throw new Error('No Groceries tile');
    tile.click();
    tile.click();
  });
  await expect(page.getByRole('status')).toContainText('Added $40.00 to Groceries');
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await expect(page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem')).toHaveCount(1);
});

test('Escape closes the sheet, saves nothing and leaves no history entry behind', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/#\/history$/);
  await addButton(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/history\?sheet=add$/);
  await typeAmount(page, '12');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(addButton(page)).toBeFocused();
  // One step back from History is Home, not a dead entry that reopens the sheet.
  await page.goBack();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await expect(sheet(page)).toHaveCount(0);
});

test('the back button closes the sheet and saves nothing', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: 'History' }).click();
  await addButton(page).click();
  await typeAmount(page, '12');
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(addButton(page)).toBeFocused();
  await page.goBack();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await expect(sheet(page)).toHaveCount(0);
});

test('the close button and a save leave no history entry behind', async ({ page }) => {
  await firstRun(page);
  await page.getByRole('link', { name: 'History' }).click();
  await addButton(page).click();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(addButton(page)).toBeFocused();

  await addButton(page).click();
  await typeAmount(page, '3');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Transport', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#\/history$/);
  await expect(addButton(page)).toBeFocused();
  await page.goBack();
  await expect(page.getByTestId('spent-line')).toHaveText('$3.00 spent of $1,800.00');
  await expect(sheet(page)).toHaveCount(0);
});

test('focus moves into the sheet, stays there, and returns to Add expense', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await expect(sheet(page)).toBeFocused();
  const insideSheet = () => page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return !!dialog && dialog !== document.activeElement && dialog.contains(document.activeElement);
  });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    expect(await insideSheet()).toBe(true);
  }
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await insideSheet()).toBe(true);
  }
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await expect(addButton(page)).toBeFocused();
});

test('the keypad and tiles carry their names and a 48px floor', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  const keypad = sheet(page).getByRole('group', { name: 'Keypad' });
  const names = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Decimal point', '0', 'Backspace'];
  await expect(keypad.getByRole('button')).toHaveCount(12);
  for (const [i, name] of names.entries()) {
    const key = keypad.getByRole('button').nth(i);
    await expect(key).toHaveAccessibleName(name);
    expect((await key.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
  const tiles = sheet(page).getByRole('group', { name: 'Tap a category to save' }).getByRole('button');
  await expect(tiles).toHaveCount(3);
  for (const tile of await tiles.all()) {
    expect((await tile.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
});

test('Backspace and the decimal point edit the amount', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  const figure = page.getByTestId('sheet-amount');
  await expect(figure).toHaveText('$0');
  await typeAmount(page, '1234.567');
  await expect(figure).toHaveText('$1,234.56');
  await page.getByRole('button', { name: 'Backspace' }).click();
  await expect(figure).toHaveText('$1,234.5');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  // An entry dated today names no date.
  await expect(page.getByRole('status')).toHaveText(/^Added \$1,234\.50 to Groceries\s*Undo$/);
});

test('the largest amount stays inside the sheet', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '999999.999');
  const figure = page.getByTestId('sheet-amount');
  await expect(figure).toHaveText('$99,999.99');
  const fits = await figure.evaluate((el) => {
    const panel = el.closest('[role="dialog"]')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    return el.scrollWidth <= el.clientWidth && text.left >= panel.left + 16 && text.right <= panel.right - 16 && box.right <= panel.right;
  });
  expect(fits).toBe(true);
});

test('Yesterday, a picked date and a trimmed title reach the entry', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '18.40');
  await sheet(page).getByRole('button', { name: /Today/ }).click();
  await sheet(page).getByRole('button', { name: 'Yesterday', exact: true }).click();
  await expect(sheet(page).getByRole('button', { name: /Yesterday/ })).toHaveCount(1);
  const title = sheet(page).getByLabel('Title');
  await expect(title).toHaveAttribute('maxlength', '140');
  expect(await title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  await title.fill('  lunch  ');
  // Enter leaves the field, which puts a phone's keyboard away; it never saves the expense.
  await title.press('Enter');
  await expect(sheet(page)).toBeFocused();
  await expect(title).toHaveValue('  lunch  ');
  await page.getByRole('button', { name: 'Dining out', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(/^Added \$18\.40 to Dining out for yesterday\s*Undo$/);
  const rows = page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveText(/^lunch\s*Yesterday, Dining out\s*\$18\.40$/);

  await addButton(page).click();
  await typeAmount(page, '9');
  await sheet(page).getByRole('button', { name: /Today/ }).click();
  // The phone's picker sets the value and fires input and change, as this does.
  await page.getByLabel('Pick a date').evaluate((el: HTMLInputElement) => {
    el.value = '2027-03-02';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(sheet(page).getByRole('button', { name: /Tue, Mar 2/ })).toBeVisible();
  await typeTitle(page, 'Milk');
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(/^Added \$9\.00 to Groceries for Mar 2\s*Undo$/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toHaveText(/^Milk\s*Tue, Mar 2, Groceries\s*\$9\.00$/);
});

test('tiles show active categories in order, each with its color key', async ({ page }) => {
  await firstRun(page);
  await seed(page, { extraCategories: ['Fun', 'Shopping'] });
  await addButton(page).click();
  const tiles = sheet(page).getByRole('group', { name: 'Tap a category to save' }).getByRole('button');
  await expect(tiles).toHaveText(['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping']);
  const keys = await tiles.evaluateAll((els) => els.map((el) => getComputedStyle(el.querySelector('.key')!).backgroundColor));
  expect(new Set(keys).size).toBe(5);
});

test('a name with a joined emoji reaches its tile unchanged', async ({ page }) => {
  const family = 'Family \u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}';
  await firstRun(page);
  await seed(page, { extraCategories: [family] });
  await addButton(page).click();
  const tile = sheet(page).getByRole('group', { name: 'Tap a category to save' }).getByRole('button').nth(3);
  expect(await tile.evaluate((el) => el.textContent)).toBe(family);
  await expect(tile).toHaveAccessibleName(family);
});

const tileGroup = (page: Page) => sheet(page).getByRole('group', { name: 'Tap a category to save' });
const backspaceBox = async (page: Page) => (await sheet(page).getByRole('button', { name: 'Backspace' }).boundingBox())!;
/** Opens the sheet and waits for its slide-up to end, since the test clock does not drive CSS animations. */
async function openSettled(page: Page) {
  await addButton(page).click();
  await sheet(page).evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
}

for (const [width, height] of [[393, 852], [402, 874]] as const) {
  test(`twelve categories fit at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await firstRun(page);
    await seed(page, { extraCategories: ['Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions'] });
    await openSettled(page);
    await expect(tileGroup(page).getByRole('button')).toHaveCount(12);
    const back = await backspaceBox(page);
    expect(back.y + back.height).toBeLessThanOrEqual(height);
    expect(await tileGroup(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  });

  test(`many categories scroll above a fixed keypad at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await firstRun(page);
    await seed(page, { extraCategories: Array.from({ length: 21 }, (_, i) => `Extra ${i + 1}`) });
    await openSettled(page);
    const tiles = tileGroup(page);
    await expect(tiles.getByRole('button')).toHaveCount(24);
    const before = await backspaceBox(page);
    expect(before.y + before.height).toBeLessThanOrEqual(height);
    expect(await tiles.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(tiles.getByRole('button', { name: 'Extra 21' })).not.toBeInViewport();
    await tiles.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(tiles.getByRole('button', { name: 'Extra 21' })).toBeInViewport();
    expect((await backspaceBox(page)).y).toBe(before.y);
  });
}

test('a failed save keeps the sheet open with the amount, and a retry saves', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  // Every store write fails until put is put back.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    (window as unknown as { restorePut: () => void }).restorePut = () => { IDBObjectStore.prototype.put = put; };
    IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  // The sheet reports the failure in place of its hint; no toast covers the keypad.
  const alert = sheet(page).getByRole('alert');
  await expect(alert).toHaveText('Could not save. Try again.');
  await expect(alert.locator('svg')).toHaveCount(1);
  await expect(page.locator('.toast')).toHaveText('');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$40');
  await expect(sheet(page).getByText('Tap a category to save')).toHaveCount(0);
  // The next key press puts the hint back.
  await page.getByRole('button', { name: '0', exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect(sheet(page).getByText('Tap a category to save')).toBeVisible();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(alert).toHaveText('Could not save. Try again.');

  await page.evaluate(() => (window as unknown as { restorePut: () => void }).restorePut());
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Added $40.00 to Groceries');
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
});

test('typing into the date field never reaches the amount', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '3');
  await sheet(page).getByRole('button', { name: /Today/ }).click();
  await page.getByLabel('Pick a date').focus();
  await page.keyboard.type('03102027');
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('sheet-amount')).toHaveText('$3');
});

test('the amount reads as Amount and is not a live region', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '12.50');
  const figure = page.getByTestId('sheet-amount').locator('..');
  await expect(figure).toHaveText('Amount $12.50');
  // Each key announces its own name; the readout itself announces nothing.
  expect(await figure.evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      if (n.hasAttribute('aria-live') || ['status', 'alert', 'log'].includes(n.getAttribute('role') ?? '') || n.tagName === 'OUTPUT') return false;
    }
    return true;
  })).toBe(true);
  await expect(page.getByRole('status')).toHaveCount(1);
});

test('the scrim hides the screen behind the sheet', async ({ page }) => {
  await firstRun(page);
  await openSettled(page);
  const opacity = await page.locator('.sheet .scrim').evaluate((el) => getComputedStyle(el).opacity);
  expect(opacity).toBe('1');
});

test('at 360x640 every tile of seven and the whole keypad show after an amount', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets']);
  await openSettled(page);
  await typeAmount(page, '12.50');
  const tiles = tileGroup(page).getByRole('button');
  await expect(tiles).toHaveCount(7);
  for (const tile of await tiles.all()) {
    await expect(tile).toBeInViewport({ ratio: 1 });
    expect((await tile.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  expect(await tileGroup(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  const back = await backspaceBox(page);
  expect(back.height).toBeGreaterThanOrEqual(48);
  // The keypad keeps the sheet's bottom padding below it.
  expect(back.y + back.height).toBeLessThanOrEqual(640 - 16);
  await expect(page.getByTestId('sheet-amount')).toBeInViewport({ ratio: 1 });
});

test('forward reopens the sheet, and closing it again leaves no extra history entry', async ({ page }) => {
  await firstRun(page);
  const start = await page.evaluate(() => history.length);
  await addButton(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await page.goForward();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/sheet=/);
  expect(await page.evaluate(() => history.length)).toBe(start + 1);
  // Home is the app's first entry again: the sheet's entry still sits ahead of it.
  await page.goForward();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId('left-figure')).toBeVisible();
});

test('a failed Undo says so', async ({ page }) => {
  await firstRun(page);
  await addButton(page).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.evaluate(() => {
    IDBObjectStore.prototype.delete = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status')).toHaveText('Could not undo. Try again.');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,760.00');
});

test('a drag down on the title or a tap above the sheet closes it', async ({ page }) => {
  await firstRun(page);
  await openSettled(page);
  const title = (await sheet(page).getByRole('heading', { name: 'Add expense' }).boundingBox())!;
  const x = title.x + title.width / 2;
  const y = title.y + title.height / 2;
  // A short drag springs back.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 4 });
  await page.mouse.up();
  await expect(sheet(page)).toBeVisible();
  // A long one closes the sheet.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 200, { steps: 8 });
  await page.mouse.up();
  await expect(sheet(page)).toHaveCount(0);
  await expect(addButton(page)).toBeFocused();

  await openSettled(page);
  await page.mouse.click(x, 20);
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/sheet=/);
});

const SEVEN = ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets'];

/** The boxes of the sheet's stacked parts, in viewport coordinates, wherever the panel is scrolled. */
async function sheetParts(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`No ${selector}`);
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    return {
      title: box('.sheet .head h2'),
      amount: box('.amountsheet .figure'),
      chips: box('.amountsheet .chips'),
      hint: box('.amountsheet .hint'),
      tiles: box('.amountsheet .tile'),
    };
  });
}

type Box = { top: number; bottom: number; left: number; right: number };
const overlaps = (a: Box, b: Box) =>
  a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5 && a.left < b.right - 0.5 && b.left < a.right - 0.5;

function expectNoOverlap(parts: Record<string, Box>) {
  const names = Object.keys(parts);
  const hits: string[] = [];
  for (const [i, a] of names.entries()) {
    for (const b of names.slice(i + 1)) if (overlaps(parts[a]!, parts[b]!)) hits.push(`${a} and ${b}`);
  }
  expect(hits).toEqual([]);
}

test('on a short screen with the title in focus, nothing in the sheet overlaps', async ({ page }) => {
  // 500px tall stands in for a page shrunk by the on-screen keyboard.
  await page.setViewportSize({ width: 393, height: 500 });
  await firstRun(page, '1800', SEVEN);
  await openSettled(page);
  await typeAmount(page, '12.50');
  const title = sheet(page).getByLabel('Title');
  await title.click();
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport({ ratio: 1 });
  const parts = await sheetParts(page);
  expect(parts.amount.top).toBeGreaterThanOrEqual(parts.title.bottom);
  expect(parts.chips.bottom).toBeLessThanOrEqual(parts.hint.top);
  expectNoOverlap(parts);  // The panel scrolls as one; two rows of tiles never scroll inside it.
  expect(await tileGroup(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});

test('in landscape, nothing in the sheet overlaps', async ({ page }) => {
  await page.setViewportSize({ width: 852, height: 393 });
  await firstRun(page, '1800', SEVEN);
  await openSettled(page);
  await typeAmount(page, '12.50');
  expectNoOverlap(await sheetParts(page));  expect(await tileGroup(page).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});

for (const [width, height] of [[402, 874], [393, 852]] as const) {
  test(`at ${width}x${height} the panel itself never scrolls, even with many categories`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await firstRun(page);
    await seed(page, { extraCategories: Array.from({ length: 21 }, (_, i) => `Extra ${i + 1}`) });
    await openSettled(page);
    const panel = page.locator('.sheet .panel');
    expect(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    expect(await tileGroup(page).evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  });
}

test('a slow save leaves a newer sheet alone', async ({ page }) => {
  await firstRun(page);
  // Every store write answers 1500ms late: long enough for the steps below to finish first in both engines.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      const request = put.apply(this, args);
      const listen = request.addEventListener.bind(request);
      request.addEventListener = ((type: string, listener: EventListener, options?: AddEventListenerOptions) =>
        listen(type, type === 'success' ? (event: Event) => { setTimeout(() => listener.call(request, event), 1500); } : listener, options)
      ) as typeof request.addEventListener;
      return request;
    };
  });
  await addButton(page).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await addButton(page).click();
  await typeAmount(page, '77');
  // The first save lands while the newer sheet is open (storage first, then, 1500ms on, the app):
  // the sheet stays, and the toast, which would sit over the keypad, waits.
  await expect.poll(() => storedExpenses(page)).toHaveLength(1);
  await page.clock.runFor(1600);
  await expect(page.getByTestId('spent-line')).toHaveText('$40.00 spent of $1,800.00');
  await expect(page.locator('.toast')).toHaveText('');
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId('sheet-amount')).toHaveText('$77');
  await expect(page).toHaveURL(/sheet=add/);
  // Once the newer sheet closes, the held toast shows, with its Undo, since nothing changed the entry.
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(/^Added \$40\.00 to Groceries\s*Undo$/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
});

test('at 360x640 a long title never truncates the date, even one in another year', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await firstRun(page);
  await openSettled(page);
  await typeAmount(page, '9');
  await sheet(page).getByRole('button', { name: /^Date:/ }).click();
  await page.getByLabel('Pick a date').evaluate((el: HTMLInputElement) => {
    el.value = '2028-03-12';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const title = sheet(page).getByLabel('Title');
  await title.fill('x'.repeat(70) + ' ' + 'y'.repeat(69));
  const date = sheet(page).getByRole('button', { name: /^Date:/ });
  await expect(date).toHaveAccessibleName('Date: Sun, Mar 12, 2028');
  // The date's text shows whole; the title takes what is left; both stay inside the sheet.
  expect(await date.locator('.text').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const panel = (await page.locator('.sheet .panel').boundingBox())!;
  for (const part of [date, title]) {
    const box = (await part.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(80);
    expect(box.x).toBeGreaterThanOrEqual(panel.x);
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
  }
});
