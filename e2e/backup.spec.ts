import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { firstRun, open, seed, slowWrites, storedCategories, storedExpenses, storedSettings, storedSweeps, typeAmount, typeTitle } from './helpers';

test('a backup restores into an empty app', async ({ page, browser }) => {
  await firstRun(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '12.50');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Dining out', exact: true }).click();
  await page.goto('./#/backup');
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false }); }); // force the download path
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup' }).click()]);
  expect(download.suggestedFilename()).toBe('budget-backup-2027-03-17.json');
  const text = await readFile((await download.path())!, 'utf8');
  expect(JSON.parse(text).expenses).toHaveLength(1);
  // Added to the plan's test: the backup date is written before the page reloads.
  await expect(page.getByRole('status')).toHaveText('Backup exported');
  await page.goto('./');
  await expect(page.getByText('Last backup today')).toBeVisible();

  const otherContext = await browser.newContext();
  const other = await otherContext.newPage(); // a second, empty phone
  await firstRun(other, '900', ['Groceries']);
  await other.goto('./#/backup');
  await other.getByRole('button', { name: 'Paste backup text' }).click();
  await other.getByLabel('Backup text').fill(text);
  await other.getByRole('button', { name: 'Check backup' }).click();
  await expect(other.getByText('1 expense')).toBeVisible();
  await other.getByRole('button', { name: 'Replace everything' }).click();
  // Added to the plan's test: the restore finishes before the page reloads.
  await expect(other.getByRole('status')).toHaveText('Backup restored');
  await other.goto('./');
  await expect(other.getByTestId('spent-line')).toHaveText('$12.50 spent of $1,800.00');
  await otherContext.close();
});

test('a file that is not a backup is refused and nothing changes', async ({ page }) => {
  await firstRun(page);
  await page.goto('./#/backup');
  await page.getByRole('button', { name: 'Paste backup text' }).click();
  // Empty, Check backup waits, in the neutral disabled fill, never the tonal Choose a backup file's.
  const check = page.getByRole('button', { name: 'Check backup' });
  await expect(check).toBeDisabled();
  const fill = (target: Locator) => target.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill(check)).not.toBe(await fill(page.locator('.filepick .face')));
  await page.getByLabel('Backup text').fill('hello');
  await page.getByRole('button', { name: 'Check backup' }).click();
  await expect(page.getByText('This text is not a budget backup.')).toBeVisible();
  await expect(page.getByText('Paste the whole backup text.')).toBeVisible();
  await page.goto('./');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
});

// Additions to the plan's tests.

const main = (page: Page) => page.locator('main.backup');
const button = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true });
const toast = (page: Page) => page.getByRole('status');
const fileInput = (page: Page) => page.getByLabel('Choose a backup file');
const REVIEW = "Replace this phone's budget?";
const reviewHeading = (page: Page) => main(page).getByRole('heading', { name: REVIEW });

/** Opens Backup from Settings, as a person does, and waits for its heading to take focus. */
async function toBackup(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Backup' })).toBeFocused();
}

async function forceDownload(page: Page) {
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }); });
}

/** Taps an export button and returns the file the browser downloaded. */
async function downloadFrom(page: Page, name: string) {
  const [download] = await Promise.all([page.waitForEvent('download'), button(page, name).click()]);
  return { name: download.suggestedFilename(), text: await readFile((await download.path())!, 'utf8') };
}

/** Every store as IndexedDB holds it. */
async function stored(page: Page) {
  return { expenses: await storedExpenses(page), sweeps: await storedSweeps(page), categories: await storedCategories(page), settings: await storedSettings(page) };
}

async function pasteAndCheck(page: Page, text: string) {
  if (await button(page, 'Paste backup text').getAttribute('aria-expanded') !== 'true') await button(page, 'Paste backup text').click();
  await main(page).getByLabel('Backup text', { exact: true }).fill(text);
  await button(page, 'Check backup').click();
}

function chooseFile(page: Page, body: string | Buffer, name = 'budget-backup-2027-03-10.json') {
  return fileInput(page).setInputFiles({ name, mimeType: 'application/json', buffer: typeof body === 'string' ? Buffer.from(body) : body });
}

/** Resolves once the export a button started has finished, whatever its outcome. */
async function exportDone(page: Page, name: string) {
  await expect(button(page, name)).not.toHaveAttribute('aria-busy', 'true');
}

/** A backup another phone made on Mar 10, 2027 at local noon. Built here, not by the app. */
function sampleBackup() {
  return {
    app: 'budget-app', schemaVersion: 1, exportedAt: new Date(2027, 2, 10, 12).toISOString(),
    categories: [
      { id: 'b-groceries', name: 'Groceries', colorIndex: 0, order: 0, archived: false },
      { id: 'b-fun', name: 'Fun', colorIndex: 4, order: 1, archived: false },
    ],
    expenses: [
      { id: 'b-e1', amountCents: 6412, categoryId: 'b-groceries', date: '2027-02-28', note: '', createdAt: 1 },
      { id: 'b-e2', amountCents: 2500, categoryId: 'b-fun', date: '2027-03-09', note: 'cinema', createdAt: 2 },
    ],
    sweeps: [{ id: 'b-s1', amountCents: 30000, date: '2027-03-01', note: '', createdAt: 3 }],
    settings: { bucketChanges: [{ month: '2027-02', amountCents: 150000 }], lastBackupAt: null, setupDone: true },
  };
}

/** The phone before a restore: four expenses and a sweep, last backed up on Mar 5. */
async function busyPhone(page: Page) {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 4000, category: 'Groceries', date: '2027-03-17' },
      { amountCents: 1840, category: 'Dining out', date: '2027-03-16' },
      { amountCents: 900, category: 'Transport', date: '2027-03-12' },
      { amountCents: 2200, category: 'Groceries', date: '2027-02-20' },
    ],
    sweeps: [{ amountCents: 40000, date: '2027-03-05' }],
    lastBackupAt: '2027-03-05',
  });
}

test('the screen shows the backup age, the storage line and three cards in order', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await expect(main(page).getByRole('button', { name: 'Back to Settings' })).toBeVisible();
  await expect(main(page).locator('section > h2')).toHaveText(['Export', 'Restore']);
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();
  await expect(main(page).getByText('Only this phone holds your whole budget. A backup file is the only full copy anywhere else.')).toBeVisible();
  await expect(main(page).getByText('A CSV opens in a spreadsheet. It cannot be restored into the app.')).toBeVisible();
  for (const control of await main(page).getByRole('button').all()) {
    const box = (await control.boundingBox())!;
    expect(box.height, await control.textContent() ?? '').toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
  }
  // The file input is reachable and as large as the control it covers.
  const pick = (await fileInput(page).boundingBox())!;
  expect(pick.height).toBeGreaterThanOrEqual(48);
  await page.goto('./#/');
  await expect(page.getByTestId('backup-line')).toHaveText('Last backup 12 days ago');
});

test('Export backup downloads the file when sharing files is not possible, and marks the backup', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await forceDownload(page);
  const file = await downloadFrom(page, 'Export backup');
  expect(file.name).toBe('budget-backup-2027-03-17.json');
  const parsed = JSON.parse(file.text);
  expect(Object.keys(parsed).sort()).toEqual(['app', 'categories', 'expenses', 'exportedAt', 'schemaVersion', 'settings', 'sweeps']);
  expect(parsed.app).toBe('budget-app');
  expect(parsed.schemaVersion).toBe(1);
  expect(Number.isFinite(Date.parse(parsed.exportedAt))).toBe(true);
  expect(parsed.expenses).toHaveLength(4);
  expect(parsed.sweeps).toHaveLength(1);
  expect(parsed.categories).toHaveLength(3);
  expect(parsed.settings.setupDone).toBe(true);
  await expect(toast(page)).toHaveText('Backup exported');
  await expect(main(page).getByText('Last backup today')).toBeVisible();
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-17');

  await main(page).getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('link', { name: /^Backup/ })).toContainText('Last backup today');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('backup-line')).toHaveText('Last backup today');
});

test('Export backup offers the file to the share sheet when it can, and marks the backup', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await page.evaluate(() => {
    const w = window as unknown as { shared: { count: number; name?: string; type?: string; title?: string }[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        w.shared.push({ count: data.files?.length ?? 0, name: data.files?.[0]?.name, type: data.files?.[0]?.type, title: data.title });
      },
    });
  });
  await button(page, 'Export backup').click();
  await expect(toast(page)).toHaveText('Backup exported');
  const shared = await page.evaluate(() => (window as unknown as { shared: unknown[] }).shared);
  // Shared as plain text: Chrome on Android shares only listed file types, and JSON is not one of them.
  expect(shared).toEqual([{ count: 1, name: 'budget-backup-2027-03-17.txt', type: 'text/plain', title: 'budget-backup-2027-03-17.txt' }]);
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-17');
  await expect(main(page).getByText('Last backup today')).toBeVisible();
});

test('a cancelled share changes nothing, and a share that fails falls back to the download', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await page.evaluate(() => {
    const w = window as unknown as { shareCalls: number; shareError: DOMException | Error };
    w.shareCalls = 0;
    w.shareError = new DOMException('Share canceled', 'AbortError');
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async () => {
        w.shareCalls += 1;
        throw w.shareError;
      },
    });
  });
  await button(page, 'Export backup').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shareCalls: number }).shareCalls)).toBe(1);
  await exportDone(page, 'Export backup');
  await expect(page.locator('.toast')).toHaveText('');
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-05');
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();

  await page.evaluate(() => { (window as unknown as { shareError: Error }).shareError = new DOMException('Permission denied', 'NotAllowedError'); });
  const file = await downloadFrom(page, 'Export backup');
  expect(file.name).toBe('budget-backup-2027-03-17.json');
  expect(JSON.parse(file.text).app).toBe('budget-app');
  await expect(toast(page)).toHaveText('Backup exported');
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-17');
  expect(await page.evaluate(() => (window as unknown as { shareCalls: number }).shareCalls)).toBe(2);
});

test('Export CSV downloads the expenses and leaves the backup age alone', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 1250, category: 'Dining out', date: '2027-03-17', note: 'lunch, with tip' }], lastBackupAt: '2027-03-05' });
  await toBackup(page);
  await forceDownload(page);
  const file = await downloadFrom(page, 'Export CSV');
  expect(file.name).toBe('budget-expenses-2027-03-17.csv');
  // A byte-order mark first, so desktop spreadsheets read accents and emoji as UTF-8.
  expect(file.text.charCodeAt(0)).toBe(0xfeff);
  expect(file.text.slice(1).split('\r\n')).toEqual(['date,amount,category,title', '2027-03-17,12.50,Dining out,"lunch, with tip"']);
  await exportDone(page, 'Export CSV');
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-05');
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();
});

test('an app with nothing logged still exports a backup, a copy and a CSV', async ({ page, browserName }) => {
  await firstRun(page);
  await toBackup(page);
  await expect(main(page).getByText('No backup yet')).toBeVisible();
  await forceDownload(page);
  const backup = await downloadFrom(page, 'Export backup');
  const parsed = JSON.parse(backup.text);
  expect([parsed.expenses, parsed.sweeps]).toEqual([[], []]);
  expect(parsed.categories).toHaveLength(3);
  await expect(toast(page)).toHaveText('Backup exported');
  const csv = await downloadFrom(page, 'Export CSV');
  expect(csv.text).toBe('\ufeffdate,amount,category,title');
  if (browserName === 'webkit') {
    // Playwright's WebKit cannot grant clipboard-read, so the clipboard is read through a stub there.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (t: string) => { (window as unknown as { copied: string }).copied = t; } });
    });
  } else {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await button(page, 'Copy backup as text').click();
  await expect(toast(page)).toHaveText('Backup copied');
});

test('Copy backup as text puts the backup on the clipboard and marks the backup', async ({ page, browserName }) => {
  await busyPhone(page);
  await toBackup(page);
  if (browserName === 'webkit') {
    // Playwright's WebKit cannot grant clipboard-read, so the clipboard is read through a stub there.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (t: string) => { (window as unknown as { copied: string }).copied = t; } });
    });
  } else {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await button(page, 'Copy backup as text').click();
  await expect(toast(page)).toHaveText('Backup copied');
  const text = browserName === 'webkit'
    ? await page.evaluate(() => (window as unknown as { copied: string }).copied)
    : await page.evaluate(() => navigator.clipboard.readText());
  const parsed = JSON.parse(text);
  expect(parsed.app).toBe('budget-app');
  expect(parsed.expenses).toHaveLength(4);
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-17');
  await expect(main(page).getByText('Last backup today')).toBeVisible();
});

test('a failed copy shows the backup text, selected, and marks nothing', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => { throw new DOMException('Write denied', 'NotAllowedError'); } });
  });
  await button(page, 'Copy backup as text').click();
  const area = main(page).getByLabel('Backup text to copy');
  await expect(area).toBeVisible();
  await expect(area).toBeFocused();
  await expect(area).toHaveAttribute('readonly', '');
  await expect(area).toHaveAccessibleDescription('Copying failed. Select all of this text and copy it.');
  await expect(main(page).getByText('Copying failed. Select all of this text and copy it.')).toBeVisible();
  const value = await area.inputValue();
  expect(JSON.parse(value).expenses).toHaveLength(4);
  expect(await area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, value.length]);
  await expect(page.locator('.toast')).toHaveText('');
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-05');

  // No clipboard at all: the same fallback. In-app navigation keeps the stub.
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); });
  await main(page).getByRole('button', { name: 'Back to Settings' }).click();
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(main(page).getByLabel('Backup text to copy')).toHaveCount(0);
  await button(page, 'Copy backup as text').click();
  await expect(main(page).getByLabel('Backup text to copy')).toBeFocused();
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-05');
});

test('a chosen file shows what it holds and what is lost; Cancel keeps everything, Replace everything restores it', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  const before = await stored(page);
  const backup = sampleBackup();
  await chooseFile(page, JSON.stringify(backup));

  await expect(reviewHeading(page)).toBeFocused();
  await expect(main(page).getByText('2 expenses, 1 sweep and 2 categories')).toBeVisible();
  await expect(main(page).getByText('From Feb 28 to Mar 9, 2027')).toBeVisible();
  await expect(main(page).getByText('Made on Mar 10, 2027')).toBeVisible();
  await expect(main(page).getByText('Removes 4 expenses, 1 sweep and 3 categories on this phone.')).toBeVisible();
  await expect(main(page).getByText(/also in the backup/)).toHaveCount(0);
  await expect(main(page).getByText('Monthly bucket: $1,800.00 becomes $1,500.00.')).toBeVisible();

  await button(page, 'Cancel').click();
  await expect(reviewHeading(page)).toHaveCount(0);
  await expect(fileInput(page)).toBeFocused();
  expect(await stored(page)).toEqual(before);

  await chooseFile(page, JSON.stringify(backup));
  await expect(reviewHeading(page)).toBeFocused();
  await button(page, 'Replace everything').click();
  await expect(toast(page)).toHaveText('Backup restored');
  await expect(toast(page).getByRole('button')).toHaveCount(0);
  await expect(reviewHeading(page)).toHaveCount(0);
  await expect(fileInput(page)).toBeFocused();

  const after = await stored(page);
  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(after.expenses).toEqual(byId(backup.expenses));
  expect(after.sweeps).toEqual(backup.sweeps);
  expect(after.categories).toEqual(byId(backup.categories));
  expect(after.settings).toEqual({ bucketChanges: backup.settings.bucketChanges, lastBackupAt: '2027-03-10', setupDone: true });
  await expect(main(page).getByText('Last backup 7 days ago')).toBeVisible();

  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,475.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$25.00 spent of $1,500.00');
  await expect(page.getByTestId('backup-line')).toHaveText('Last backup 7 days ago');
});

test('the viewed month returns to the current month after a restore', async ({ page }) => {
  await busyPhone(page);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'February 2027' })).toBeVisible();
  await toBackup(page);
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await button(page, 'Replace everything').click();
  await expect(toast(page)).toHaveText('Backup restored');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'March 2027' })).toBeVisible();
});

test('each refused file shows its exact message and changes nothing', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  const before = await stored(page);
  const alert = main(page).getByRole('alert');
  // Each refusal that names no way out of its own gets one, on its own line.
  const fix = 'Choose the file this app exported.';

  await chooseFile(page, 'not json at all', 'notes.json');
  await expect(alert).toHaveText(`This file is not a budget backup.${fix}`);
  await expect(alert.locator('.fix')).toHaveText(fix);
  await expect(reviewHeading(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(before);

  await chooseFile(page, JSON.stringify({ ...sampleBackup(), schemaVersion: 2 }));
  await expect(alert).toHaveText('This backup comes from a newer version of the app. Update the app, then restore.');
  expect(await stored(page)).toEqual(before);

  const damaged = sampleBackup();
  damaged.expenses[1]!.categoryId = 'nowhere';
  await chooseFile(page, JSON.stringify(damaged));
  await expect(alert).toHaveText(`This backup is damaged: expense 2 has an unknown category.${fix}`);
  expect(await stored(page)).toEqual(before);

  const unfinished = sampleBackup();
  unfinished.settings.setupDone = false;
  await pasteAndCheck(page, JSON.stringify(unfinished));
  // Pasted text gets the paste's way out.
  await expect(alert).toHaveText('This backup is damaged: the settings say setup was never finished.Paste the whole backup text.');
  expect(await stored(page)).toEqual(before);

  // Over 5 MB: refused before it is read.
  await chooseFile(page, Buffer.alloc(5 * 1024 * 1024 + 1, 32));
  await expect(alert).toHaveText(`This file is too large to be a budget backup.${fix}`);
  await expect(reviewHeading(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(before);

  // The same refusal twice is announced twice: the alert is new each time.
  const first = await alert.elementHandle();
  await chooseFile(page, Buffer.alloc(5 * 1024 * 1024 + 1, 32));
  await expect(alert).toHaveText(`This file is too large to be a budget backup.${fix}`);
  expect(await first!.evaluate((el) => el.isConnected)).toBe(false);
});

test('a hand-edited file with repeated and gapped orders and a stray color restores with both repaired', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  const backup = sampleBackup();
  backup.categories = [
    { id: 'b-groceries', name: 'Groceries', colorIndex: 1000003, order: 5, archived: false },
    { id: 'b-fun', name: 'Fun', colorIndex: 4, order: 5, archived: false },
    { id: 'b-rent', name: 'Old rent', colorIndex: 2, order: 0, archived: true },
    { id: 'b-pets', name: 'Pets', colorIndex: 7, order: 2, archived: false },
  ];
  await chooseFile(page, JSON.stringify(backup));
  await expect(main(page).getByText('2 expenses, 1 sweep and 4 categories')).toBeVisible();
  await button(page, 'Replace everything').click();
  await expect(toast(page)).toHaveText('Backup restored');

  const categories = (await storedCategories(page)).sort((a, b) => a.order - b.order);
  expect(categories.map((c) => [c.name, c.order])).toEqual([['Pets', 0], ['Groceries', 1], ['Fun', 2], ['Old rent', 3]]);
  for (const c of categories) expect(c.colorIndex >= 0 && c.colorIndex <= 7, `${c.name}: ${c.colorIndex}`).toBe(true);
  expect(categories.find((c) => c.name === 'Groceries')!.colorIndex).toBe(3);

  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByRole('dialog', { name: 'Add expense' }).locator('.tile .name')).toHaveText(['Pets', 'Groceries', 'Fun']);
});

test('a double-dispatched Replace everything restores once', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await expect(reviewHeading(page)).toBeFocused();
  await page.evaluate(() => {
    const w = window as unknown as { clears: number };
    w.clears = 0;
    const clear = IDBObjectStore.prototype.clear;
    IDBObjectStore.prototype.clear = function (this: IDBObjectStore) {
      w.clears += 1;
      return clear.call(this);
    };
  });
  await button(page, 'Replace everything').evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await expect(toast(page)).toHaveText('Backup restored');
  // One restore clears the four stores once each.
  expect(await page.evaluate(() => (window as unknown as { clears: number }).clears)).toBe(4);
  expect(await storedExpenses(page)).toHaveLength(2);
});

test('a restore that cannot be written says so and leaves everything as it was', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  const before = await stored(page);
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await expect(reviewHeading(page)).toBeFocused();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
  });
  await button(page, 'Replace everything').click();
  await expect(main(page).getByRole('alert')).toHaveText('Could not restore. Nothing was changed.');
  await expect(page.locator('.toast')).toHaveText('');
  // The review stays, so the person can try again or cancel.
  await expect(button(page, 'Replace everything')).toBeFocused();
  expect(await stored(page)).toEqual(before);
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$67.40 spent of $1,800.00');
});

test('a save still in flight when a restore starts lands before it, and nothing from before the restore lands after it', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 4000, category: 'Groceries', date: '2027-03-17' }], lastBackupAt: '2027-03-05' });
  // A backup of this phone as it stands, so the restored records carry the ids the sheet writes to.
  await toBackup(page);
  await forceDownload(page);
  const backup = await downloadFrom(page, 'Export backup');
  await expect(toast(page)).toHaveText('Backup exported');
  const backupExpenses = JSON.parse(backup.text).expenses;

  // Edit the expense, and leave the sheet while its save is still being written.
  await page.getByRole('link', { name: 'History' }).click();
  await page.locator('main.history').getByRole('list').getByRole('button', { name: /Groceries/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit expense' });
  await sheet.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
  await typeAmount(page, '0');
  await slowWrites(page, 4000);
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await page.goBack();
  await expect(sheet).toHaveCount(0);

  // Record every toast from here on.
  await page.evaluate(() => {
    const w = window as unknown as { toasts: string[] };
    w.toasts = [];
    new MutationObserver(() => {
      const text = document.querySelector('.toast')?.textContent ?? '';
      if (text) w.toasts.push(text);
    }).observe(document.querySelector('.toast')!, { subtree: true, childList: true, characterData: true });
  });
  await toBackup(page);
  await pasteAndCheck(page, backup.text);
  await expect(reviewHeading(page)).toBeFocused();
  // The save has not finished: its toast has not appeared.
  await expect(page.locator('.toast')).toHaveText('');
  await button(page, 'Replace everything').click();
  // While the restore runs, the app takes no taps: no sheet can open and no Undo can run.
  await expect(page.locator('[inert] nav.tabbar')).toHaveCount(1);
  await expect(toast(page)).toHaveText('Backup restored', { timeout: 20_000 });
  await expect(page.locator('[inert] nav.tabbar')).toHaveCount(0);
  // The save's toast, with its Undo, never showed.
  expect(await page.evaluate(() => (window as unknown as { toasts: string[] }).toasts.filter((t) => t !== 'Backup restored'))).toEqual([]);
  expect(await storedExpenses(page)).toEqual(backupExpenses);

  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.locator('main.history').getByRole('list').getByRole('button', { name: /Groceries/ })).toHaveAccessibleName('Groceries, $40.00');
  expect(await storedExpenses(page)).toEqual(backupExpenses);
});

test('the storage line follows the browser in each state', async ({ page }) => {
  await busyPhone(page);
  const stub = (persisted: boolean, grants: boolean) => page.evaluate(([p, g]) => {
    const w = window as unknown as { persistCalls: number };
    w.persistCalls = 0;
    let state = p;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persisted: async () => state,
        persist: async () => {
          w.persistCalls += 1;
          state = g;
          return g;
        },
      },
    });
  }, [persisted, grants] as const);
  // In-app navigation keeps the stubs: a goto can reload the page (WebKit does).
  const reopen = async () => {
    await main(page).getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('link', { name: /^Backup/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Backup' })).toBeFocused();
  };
  const help = 'Protected storage is not cleared when the phone runs low on space.';

  await toBackup(page);
  await stub(true, true);
  await reopen();
  await expect(main(page).getByText('Storage protected', { exact: true })).toBeVisible();
  await expect(main(page).getByText(help)).toBeVisible();
  await expect(button(page, 'Protect storage')).toHaveCount(0);

  await stub(false, true);
  await reopen();
  await expect(main(page).getByText('Storage not protected', { exact: true })).toBeVisible();
  await button(page, 'Protect storage').click();
  await expect(main(page).getByText('Storage protected', { exact: true })).toBeVisible();
  await expect(button(page, 'Protect storage')).toHaveCount(0);

  await stub(false, false);
  await reopen();
  await expect(main(page).getByText('Storage not protected', { exact: true })).toBeVisible();
  await button(page, 'Protect storage').click();
  await expect(main(page).getByText('Storage not protected. The browser decides this, and adding the app to the Home Screen helps.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { persistCalls: number }).persistCalls)).toBe(1);

  await page.evaluate(() => { Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined }); });
  await reopen();
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();
  await expect(main(page).getByText(/Storage/)).toHaveCount(0);
  await expect(main(page).getByText(help)).toHaveCount(0);
});

test('Backup opens from a link with a way back to Settings', async ({ page }) => {
  await open(page);
  await page.getByLabel('Monthly bucket').fill('1800');
  await page.getByRole('checkbox', { name: 'Groceries' }).check();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.goto('./#/backup');
  await main(page).getByRole('button', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('a backup shared as text restores from a .txt file', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await expect(fileInput(page)).toHaveAttribute('accept', 'application/json,.json,text/plain,.txt');
  await fileInput(page).setInputFiles({ name: 'budget-backup-2027-03-10.txt', mimeType: 'text/plain', buffer: Buffer.from(JSON.stringify(sampleBackup())) });
  await expect(reviewHeading(page)).toBeFocused();
  await expect(main(page).getByText('2 expenses, 1 sweep and 2 categories')).toBeVisible();
  await button(page, 'Replace everything').click();
  await expect(toast(page)).toHaveText('Backup restored');
  expect(await storedExpenses(page)).toHaveLength(2);
});

test('the review counts what leaves the phone, how much of it the backup holds, and a different bucket only when it differs', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  // A backup of this phone as it stands: every entry is in it, and the bucket matches.
  await forceDownload(page);
  const mine = await downloadFrom(page, 'Export backup');
  await expect(toast(page)).toHaveText('Backup exported');
  await chooseFile(page, mine.text);
  await expect(reviewHeading(page)).toBeFocused();
  await expect(main(page).getByText('Removes 4 expenses, 1 sweep and 3 categories on this phone.')).toBeVisible();
  await expect(main(page).getByText('All of them are also in the backup.')).toBeVisible();
  await expect(main(page).getByText(/^Monthly bucket:/)).toHaveCount(0);
  await button(page, 'Cancel').click();

  // The same day, an hour later, one more expense: the backup was made today, and still lacks it.
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '7');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Transport', exact: true }).click();
  await expect(toast(page)).toContainText('Added $7.00');
  await chooseFile(page, mine.text);
  await expect(main(page).getByText('Removes 5 expenses, 1 sweep and 3 categories on this phone.')).toBeVisible();
  await expect(main(page).getByText('5 of them are also in the backup.')).toBeVisible();
  await button(page, 'Cancel').click();

  // Another phone's backup holds none of these records.
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await expect(main(page).getByText('Removes 5 expenses, 1 sweep and 3 categories on this phone.')).toBeVisible();
  await expect(main(page).getByText(/also in the backup/)).toHaveCount(0);
});

test('the review on a phone with nothing logged says so, and reads what comes in and what is lost', async ({ page }) => {
  await firstRun(page);
  await toBackup(page);
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await expect(reviewHeading(page)).toBeFocused();
  const incoming = main(page).getByRole('group', { name: 'After replacing, this phone has' });
  const outgoing = main(page).getByRole('group', { name: 'Removed from this phone' });
  await expect(incoming).toContainText('2 expenses, 1 sweep and 2 categories');
  await expect(outgoing).toContainText('Nothing is logged on this phone yet.');
  await expect(main(page).getByText('Monthly bucket: $1,800.00 becomes $1,500.00.')).toBeVisible();
  await expect(main(page).getByText(/^Removes /)).toHaveCount(0);
  await expect(main(page).getByText(/also in the backup/)).toHaveCount(0);
});

/** Puts an expense in a category that does not exist straight into IndexedDB, then reloads. */
async function plantOrphan(page: Page) {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('budget-app');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('expenses', 'readwrite');
    tx.objectStore('expenses').put({ id: 'orphan', amountCents: 500, categoryId: 'gone', date: '2027-03-17', note: '', createdAt: 1 });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = reject; });
    db.close();
  });
  await page.reload();
  await expect(page.getByTestId('left-figure')).toBeVisible();
}

test('a backup the gate would refuse is never handed out', async ({ page }) => {
  await firstRun(page);
  await seed(page, { lastBackupAt: '2027-03-05' });
  await plantOrphan(page);
  await toBackup(page);
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await forceDownload(page);
  await page.evaluate(() => {
    const w = window as unknown as { copies: number };
    w.copies = 0;
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => { w.copies += 1; } });
  });
  const message = 'An expense in History shows no category. Give it a category, then export again.';
  const alert = main(page).locator('.export').getByRole('alert');

  await button(page, 'Export backup').click();
  await expect(alert).toHaveText(message);
  await exportDone(page, 'Export backup');
  await button(page, 'Copy backup as text').click();
  await expect(alert).toHaveText(message);
  await exportDone(page, 'Copy backup as text');
  await expect(main(page).getByLabel('Backup text to copy')).toHaveCount(0);

  expect(downloads).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { copies: number }).copies)).toBe(0);
  await expect(page.locator('.toast')).toHaveText('');
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-05');
  await expect(main(page).getByText('Last backup 12 days ago')).toBeVisible();

  // History shows the entry as having no category; giving it one clears the block.
  await page.getByRole('link', { name: 'History' }).click();
  const orphan = page.locator('main.history').getByRole('list').getByRole('button', { name: /^No category/ });
  await expect(orphan).toHaveAccessibleName('No category, $5.00');
  await orphan.click();
  const sheet = page.getByRole('dialog', { name: 'Edit expense' });
  await sheet.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
  await sheet.getByRole('button', { name: 'Groceries', exact: true }).click();
  await sheet.getByRole('button', { name: 'Save changes' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('main.history').getByRole('list').getByRole('button', { name: /^No category/ })).toHaveCount(0);
  await toBackup(page);
  await forceDownload(page);
  const file = await downloadFrom(page, 'Export backup');
  expect(JSON.parse(file.text).expenses).toHaveLength(1);
  await expect(main(page).locator('.export').getByRole('alert')).toHaveCount(0);
  expect((await storedSettings(page)).lastBackupAt).toBe('2027-03-17');
});

test('Protect storage without the persist call shows the declined line', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => false } });
  });
  await main(page).getByRole('button', { name: 'Back to Settings' }).click();
  await page.getByRole('link', { name: /^Backup/ }).click();
  await button(page, 'Protect storage').click();
  await expect(main(page).getByText('Storage not protected. The browser decides this, and adding the app to the Home Screen helps.')).toBeVisible();
});

test.describe('two open copies of the app', () => {
  /** A second copy on the same storage: another tab in the same browser context. */
  async function secondCopy(page: Page) {
    const other = await page.context().newPage();
    await other.goto('./');
    await expect(other.getByTestId('left-figure')).toBeVisible();
    return other;
  }

  test('a restore in one copy reaches the other without a reload, and closes its sheet and toast', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await expect(b.getByTestId('spent-line')).toHaveText('$67.40 spent of $1,800.00');
    // Leave a toast with an Undo showing in B.
    await b.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(b, '3');
    await typeTitle(b);
    await b.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(b.getByRole('status').getByRole('button', { name: 'Undo' })).toBeVisible();

    await toBackup(page);
    await chooseFile(page, JSON.stringify(sampleBackup()));
    await button(page, 'Replace everything').click();
    await expect(toast(page)).toHaveText('Backup restored');

    await expect(b.getByTestId('spent-line')).toHaveText('$25.00 spent of $1,500.00');
    await expect(b.locator('.toast')).toHaveText('');

    // An open sheet in B closes on the next restore.
    await b.getByRole('button', { name: 'Add expense' }).click();
    await expect(b.getByRole('dialog', { name: 'Add expense' })).toBeVisible();
    await chooseFile(page, JSON.stringify(sampleBackup()));
    await button(page, 'Replace everything').click();
    await expect(toast(page)).toHaveText('Backup restored');
    await expect(b.getByRole('dialog', { name: 'Add expense' })).toHaveCount(0);
    await expect(b.locator('.toast')).toHaveText('');
    // B's tiles now come from the restored categories.
    await b.getByRole('button', { name: 'Add expense' }).click();
    await expect(b.getByRole('dialog', { name: 'Add expense' }).locator('.tile .name')).toHaveText(['Groceries', 'Fun']);
    await b.close();
  });

  test('a save in one copy updates the Home of the other', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '10');
    await typeTitle(page);
    await page.getByRole('button', { name: 'Transport', exact: true }).click();
    await expect(page.getByTestId('spent-line')).toHaveText('$77.40 spent of $1,800.00');
    await expect(b.getByTestId('spent-line')).toHaveText('$77.40 spent of $1,800.00');
    await b.close();
  });

  test('an export in one copy keeps a bucket the other copy set', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await b.getByRole('link', { name: 'Settings' }).click();
    await expect(b.getByLabel('Monthly bucket')).toHaveValue('1800');

    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Monthly bucket').fill('900');
    await page.getByRole('button', { name: 'Save bucket' }).click();
    await expect(toast(page)).toContainText('Bucket set to $900.00 a month');
    // B has re-read the store: its field shows the new bucket.
    await expect(b.getByLabel('Monthly bucket')).toHaveValue('900');

    await b.getByRole('link', { name: /^Backup/ }).click();
    await forceDownload(b);
    await downloadFrom(b, 'Export backup');
    await expect(b.getByRole('status')).toHaveText('Backup exported');
    const settings = await storedSettings(page);
    expect(settings.bucketChanges.find((c) => c.month === '2027-03')?.amountCents).toBe(90000);
    expect(settings.lastBackupAt).toBe('2027-03-17');
    await b.close();
  });

  const REPLACED = 'This budget was replaced from a backup in another window. Your last change was not saved.';
  const EXPORTED_BEFORE = 'This budget was replaced from a backup in another window. The file you just exported holds the budget from before that.';
  const historyRows = (p: Page) => p.locator('main.history').getByRole('list').getByRole('button');
  /**
   * Asserts a sheet stays open after the other copy's save has reached this one. A close would run
   * through history.back(), which a background tab can process a little later, so the check waits a
   * bounded time for any close before it looks again.
   */
  async function stillOpen(p: Page, sheet: ReturnType<Page['getByRole']>, query: RegExp) {
    await p.waitForTimeout(750);
    await expect(sheet).toBeVisible();
    await expect(p).toHaveURL(query);
  }
  async function openRowIn(p: Page, name: RegExp) {
    await historyRows(p).filter({ hasText: name }).first().click();
    const sheet = p.getByRole('dialog', { name: 'Edit expense' });
    await sheet.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
    return sheet;
  }

  test('a half-typed add sheet in one copy survives a save in the other, then saves correctly', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await b.getByRole('button', { name: 'Add expense' }).click();
    const sheet = b.getByRole('dialog', { name: 'Add expense' });
    await typeAmount(b, '42');
    await typeTitle(b);

    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '10');
    await typeTitle(page);
    await page.getByRole('button', { name: 'Transport', exact: true }).click();
    await expect(page.getByTestId('spent-line')).toHaveText('$77.40 spent of $1,800.00');
    // B has re-read the store (its Home, behind the sheet, shows A's save) and kept its sheet.
    await expect(b.getByTestId('spent-line')).toHaveText('$77.40 spent of $1,800.00');
    await stillOpen(b, sheet, /sheet=add/);
    await expect(b.getByTestId('sheet-amount')).toHaveText('$42');

    await sheet.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(b.getByTestId('spent-line')).toHaveText('$119.40 spent of $1,800.00');
    await expect(page.getByTestId('spent-line')).toHaveText('$119.40 spent of $1,800.00');
    expect((await storedExpenses(page)).map((e) => e.amountCents).sort((x, y) => x - y)).toEqual([900, 1000, 1840, 2200, 4000, 4200]);
    await b.close();
  });

  test('a save in the other copy takes the Undo off a toast, and leaves its text', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await b.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(b, '3');
    await typeTitle(b);
    await b.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(b.getByRole('status').getByRole('button', { name: 'Undo' })).toBeVisible();
    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '10');
    await typeTitle(page);
    await page.getByRole('button', { name: 'Transport', exact: true }).click();
    await expect(b.getByTestId('spent-line')).toHaveText('$80.40 spent of $1,800.00');
    await expect(b.getByRole('status')).toHaveText('Added $3.00 to Groceries');
    await expect(b.getByRole('status').getByRole('button')).toHaveCount(0);
    await b.close();
  });

  test('a half-edited edit sheet survives a save in the other copy to another entry and to its own', async ({ page }) => {
    await busyPhone(page);
    const b = await secondCopy(page);
    await b.getByRole('link', { name: 'History' }).click();
    const bSheet = await openRowIn(b, /Groceries.*\$40\.00/);
    await typeAmount(b, '0'); // $40 becomes $400: B changes the amount only

    // A changes another entry: B's sheet stays as it was.
    await page.getByRole('link', { name: 'History' }).click();
    let aSheet = await openRowIn(page, /Dining out.*\$18\.40/);
    await page.getByRole('button', { name: 'Backspace' }).click();
    await typeAmount(page, '5'); // $18.40 becomes $18.45
    await aSheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(aSheet).toHaveCount(0);
    await expect(b.locator('[data-entry="seed-expense-2"]')).toContainText('$18.45');
    await stillOpen(b, bSheet, /sheet=edit/);
    await expect(b.getByTestId('sheet-amount')).toHaveText('$400');

    // A changes the same entry's category: B's save then lays only its amount over A's version.
    aSheet = await openRowIn(page, /Groceries.*\$40\.00/);
    await aSheet.getByRole('button', { name: 'Transport', exact: true }).click();
    await aSheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(aSheet).toHaveCount(0);
    await expect(b.locator('[data-entry="seed-expense-1"]')).toContainText('Transport');
    await stillOpen(b, bSheet, /sheet=edit/);
    await bSheet.getByRole('button', { name: 'Save changes' }).click();
    await expect(bSheet).toHaveCount(0);

    const categories = await storedCategories(page);
    const transport = categories.find((c) => c.name === 'Transport')!.id;
    const [first, second] = await storedExpenses(page);
    expect(first).toMatchObject({ id: 'seed-expense-1', amountCents: 40000, categoryId: transport });
    expect(second).toMatchObject({ id: 'seed-expense-2', amountCents: 1845 });
    await b.close();
  });

  /** Records every toast a copy shows from now on, so a later restore's cleanup cannot hide one from the test. */
  async function recordToasts(p: Page) {
    await p.evaluate(() => {
      const w = window as unknown as { toasts: string[] };
      w.toasts = [];
      new MutationObserver(() => {
        const text = document.querySelector('.toast')?.textContent ?? '';
        if (text && w.toasts[w.toasts.length - 1] !== text) w.toasts.push(text);
      }).observe(document.querySelector('.toast')!, { subtree: true, childList: true, characterData: true });
    });
  }
  const toastsOf = (p: Page) => p.evaluate(() => (window as unknown as { toasts: string[] }).toasts);

  test('copies that act on the old data while a restore lands write nothing, mark nothing and say why', async ({ page }) => {
    // Six copies of the app and a 6 s write: about 25 s beside other tests, too near the default 30 s.
    test.setTimeout(60_000);
    await busyPhone(page);
    // Five more copies, each about to act on the old data: B is on Backup, ready to export; C has $6
    // typed in its add sheet; D has a $50 sweep typed; E is renaming Groceries; F has a new bucket typed.
    const b = await secondCopy(page);
    await b.getByRole('link', { name: 'Settings' }).click();
    await b.getByRole('link', { name: /^Backup/ }).click();
    await forceDownload(b);
    const c = await secondCopy(page);
    await c.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(c, '6');
    await typeTitle(c);
    const d = await secondCopy(page);
    await d.getByRole('link', { name: /Savings/ }).click();
    await d.getByRole('button', { name: 'Add sweep' }).click();
    const sweepSheet = d.getByRole('dialog', { name: 'Add sweep' });
    await sweepSheet.evaluate((el) => Promise.all(el.parentElement!.getAnimations({ subtree: true }).map((a) => a.finished)));
    await typeAmount(d, '50');
    const e = await secondCopy(page);
    await e.getByRole('link', { name: 'Settings' }).click();
    await e.getByRole('link', { name: /^Categories/ }).click();
    await e.getByRole('button', { name: 'Rename Groceries' }).click();
    await e.getByLabel('Name for Groceries').fill('Food');
    const f = await secondCopy(page);
    await f.getByRole('link', { name: 'Settings' }).click();
    await f.getByLabel('Monthly bucket').fill('700');
    for (const p of [b, c, d, e, f]) await recordToasts(p);

    // A restores, slowed by 6 s: the store is replaced at once, and the other copies hear of it only
    // when A's write reports back.
    await toBackup(page);
    await chooseFile(page, JSON.stringify(sampleBackup()));
    await expect(reviewHeading(page)).toBeFocused();
    await slowWrites(page, 6000);
    await button(page, 'Replace everything').click();
    await expect.poll(async () => (await storedExpenses(b)).map((x) => x.id)).toEqual(['b-e1', 'b-e2']);
    await expect(b.locator('.toast')).toHaveText('');

    // Meanwhile each copy acts on the old data. B's export goes out, built from the old data, but
    // is not marked, and the card says what the file holds. The others' writes are all refused.
    const file = await downloadFrom(b, 'Export backup');
    await expect(b.locator('.export').getByRole('alert')).toHaveText(EXPORTED_BEFORE);
    await c.getByRole('dialog', { name: 'Add expense' }).getByRole('button', { name: 'Dining out', exact: true }).click();
    await expect(c.getByRole('dialog', { name: 'Add expense' })).toHaveCount(0);
    await sweepSheet.getByRole('button', { name: 'Save sweep' }).click();
    await expect(sweepSheet).toHaveCount(0);
    await e.getByRole('button', { name: 'Save name' }).click();
    await f.getByRole('button', { name: 'Save bucket' }).click();
    for (const p of [c, d, e, f]) await expect.poll(() => toastsOf(p)).toContain(REPLACED);
    await expect(toast(page)).toHaveText('Backup restored', { timeout: 20_000 });
    // B said so in its card, not in a toast: its export did go out.
    expect(await toastsOf(b)).toEqual([]);
    await expect(b.locator('.export').getByRole('alert')).toHaveText(EXPORTED_BEFORE);

    // The store holds the restore and nothing else.
    const backup = sampleBackup();
    expect(await storedExpenses(page)).toEqual(backup.expenses);
    expect(await storedSweeps(page)).toEqual(backup.sweeps);
    expect((await storedCategories(page)).map((x) => [x.id, x.name]).sort()).toEqual([['b-fun', 'Fun'], ['b-groceries', 'Groceries']]);
    expect(await storedSettings(page)).toEqual({ bucketChanges: backup.settings.bucketChanges, lastBackupAt: '2027-03-10', setupDone: true });
    // B's file was built from the old data before the restore reached it; it was not marked.
    expect(JSON.parse(file.text).expenses).toHaveLength(4);
    // Every copy now shows the restored budget.
    for (const p of [b, c, d, e, f]) {
      await p.getByRole('link', { name: 'Home' }).click();
      await expect(p.getByTestId('spent-line')).toHaveText('$25.00 spent of $1,500.00');
    }

    // A's next export restores on a fresh phone.
    await forceDownload(page);
    const next = await downloadFrom(page, 'Export backup');
    await expect(toast(page)).toHaveText('Backup exported', { timeout: 15_000 });
    const freshContext = await page.context().browser()!.newContext();
    const fresh = await freshContext.newPage();
    await firstRun(fresh, '900', ['Groceries']);
    await fresh.goto('./#/backup');
    await fresh.getByRole('button', { name: 'Paste backup text' }).click();
    await fresh.getByLabel('Backup text', { exact: true }).fill(next.text);
    await fresh.getByRole('button', { name: 'Check backup' }).click();
    await expect(fresh.getByText('2 expenses, 1 sweep and 2 categories')).toBeVisible();
    await fresh.getByRole('button', { name: 'Replace everything' }).click();
    await expect(fresh.getByRole('status')).toHaveText('Backup restored');
    await freshContext.close();
    for (const p of [b, c, d, e, f]) await p.close();
  });

  test('an exported backup never carries the store generation', async ({ page }) => {
    await busyPhone(page);
    await toBackup(page);
    await chooseFile(page, JSON.stringify(sampleBackup()));
    await button(page, 'Replace everything').click();
    await expect(toast(page)).toHaveText('Backup restored');
    await forceDownload(page);
    const file = await downloadFrom(page, 'Export backup');
    expect(file.text).not.toContain('generation');
    expect(Object.keys(JSON.parse(file.text).settings).sort()).toEqual(['bucketChanges', 'lastBackupAt', 'setupDone']);
  });
});

test('Replace everything reads as the one action that cannot be undone, legibly in both themes', async ({ page }) => {
  await busyPhone(page);
  await toBackup(page);
  await chooseFile(page, JSON.stringify(sampleBackup()));
  await expect(reviewHeading(page)).toBeFocused();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // A theme switch runs the buttons' color transitions; measure once they have finished.
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    const look = await button(page, 'Replace everything').evaluate((el) => {
      const lum = (c: string) => {
        const [r, g, b] = c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const style = getComputedStyle(el);
      const card = getComputedStyle(el.closest('.card')!).backgroundColor;
      const danger = getComputedStyle(document.documentElement).getPropertyValue('--danger').trim();
      const probe = document.createElement('span');
      probe.style.color = danger;
      document.body.append(probe);
      const dangerRgb = getComputedStyle(probe).color;
      probe.remove();
      const title = getComputedStyle(document.querySelector('.review .outgoing .side-title')!).color;
      return {
        text: contrast(style.color, card), edge: contrast(style.borderTopColor, card), width: parseFloat(style.borderTopWidth),
        fill: style.backgroundColor, card, color: style.color, dangerRgb, title, icon: !!el.querySelector('svg'),
      };
    });
    expect(look.color, scheme).toBe(look.dangerRgb);
    expect(look.title, scheme).toBe(look.dangerRgb);
    expect(look.fill, scheme).toBe(look.card);
    expect(look.icon).toBe(true);
    expect(look.width).toBeGreaterThanOrEqual(1);
    expect(look.text, scheme).toBeGreaterThanOrEqual(4.5);
    expect(look.edge, scheme).toBeGreaterThanOrEqual(3);
  }
});
