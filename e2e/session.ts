import { expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { firstRun, typeAmount, typeTitle } from './helpers';

const backupMain = (page: Page) => page.locator('main.backup');
const backupButton = (page: Page, name: string) => backupMain(page).getByRole('button', { name, exact: true });
const historyRows = (page: Page) => page.locator('main.history').getByRole('list').getByRole('button');

/** Taps an export button on Backup and returns the text of the file the browser downloaded. */
async function downloadFrom(page: Page, name: string): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), backupButton(page, name).click()]);
  return readFile((await download.path())!, 'utf8');
}

/** Waits until the export a button started has finished, whatever its outcome. */
async function exportDone(page: Page, name: string) {
  await expect(backupButton(page, name)).not.toHaveAttribute('aria-busy', 'true');
}

/**
 * One session that opens every screen and takes every export path, for the checks that watch a
 * whole session (the network record and the content security policy). In order: first run; Home
 * with two expenses and a month step; History with an edit and a delete; Savings with a sweep;
 * Settings with a bucket change; Categories with a new one; Backup with Export backup through the
 * share sheet and by download, Export CSV through the share sheet and by download, Copy backup as
 * text, a restore from the downloaded file, and a restore from the pasted text. A headless browser
 * has no share sheet, so `share` is a stub that takes the file, which still runs the app's own
 * share code.
 */
export async function fullSession(page: Page, browserName: string) {
  await firstRun(page);

  // Home
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '12.50');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Dining out', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,787.50');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, '40');
  await typeTitle(page);
  await page.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,747.50');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByTestId('spent-line')).toHaveText('$52.50 spent of $1,800.00');

  // History: an edit, then a delete
  await page.getByRole('link', { name: 'History' }).click();
  await historyRows(page).filter({ hasText: 'Groceries' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await page.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(page, '25');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(historyRows(page).filter({ hasText: 'Groceries' })).toHaveAccessibleName('Lunch, Groceries, $25.00');
  await historyRows(page).filter({ hasText: 'Dining out' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(historyRows(page)).toHaveCount(1);

  // Savings
  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('link', { name: /Savings/ }).click();
  await page.getByRole('button', { name: 'Add sweep' }).click();
  await typeAmount(page, '400');
  await page.getByRole('button', { name: 'Save sweep' }).click();
  await expect(page.getByTestId('saved-month')).toHaveText('$400.00');

  // Settings and Categories
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Monthly bucket').fill('2100');
  await page.getByRole('button', { name: 'Save bucket' }).click();
  await expect(page.getByRole('status')).toContainText('Bucket set to $2,100.00 a month');
  await page.getByRole('link', { name: /Categories/ }).click();
  await page.getByLabel('New category').fill('Coffee');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.locator('main.categories').getByRole('list', { name: 'Active categories' })).toContainText('Coffee');
  await page.getByRole('button', { name: 'Back to Settings' }).click();

  // Backup: every export path
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Backup' })).toBeFocused();
  await page.evaluate(() => {
    const w = window as unknown as { shared: string[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: ShareData) => { w.shared.push(data.files?.[0]?.name ?? ''); } });
  });
  await backupButton(page, 'Export backup').click();
  await exportDone(page, 'Export backup');
  await backupButton(page, 'Export CSV').click();
  await exportDone(page, 'Export CSV');
  expect(await page.evaluate(() => (window as unknown as { shared: string[] }).shared))
    .toEqual(['budget-backup-2027-03-17.txt', 'budget-expenses-2027-03-17.csv']);

  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }); });
  const backupText = await downloadFrom(page, 'Export backup');
  expect(JSON.parse(backupText).expenses).toHaveLength(1);
  await exportDone(page, 'Export backup');
  expect(await downloadFrom(page, 'Export CSV')).toContain('Groceries');
  await exportDone(page, 'Export CSV');

  if (browserName === 'webkit') {
    // Playwright's WebKit cannot grant clipboard-read, so the clipboard is read through a stub there.
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (t: string) => { (window as unknown as { copied: string }).copied = t; } });
    });
  } else {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  }
  await backupButton(page, 'Copy backup as text').click();
  await expect(page.getByRole('status')).toHaveText('Backup copied');
  const copied = browserName === 'webkit'
    ? await page.evaluate(() => (window as unknown as { copied: string }).copied)
    : await page.evaluate(() => navigator.clipboard.readText());

  // Restore from the downloaded file, then from the pasted text
  await backupMain(page).getByLabel('Choose a backup file').setInputFiles({
    name: 'budget-backup-2027-03-17.json', mimeType: 'application/json', buffer: Buffer.from(backupText),
  });
  await backupButton(page, 'Replace everything').click();
  await expect(page.getByRole('status')).toHaveText('Backup restored');
  await expect(backupButton(page, 'Replace everything')).toHaveCount(0);
  await backupButton(page, 'Paste backup text').click();
  await backupMain(page).getByLabel('Backup text', { exact: true }).fill(copied);
  await backupButton(page, 'Check backup').click();
  await backupButton(page, 'Replace everything').click();
  await expect(page.getByRole('status')).toHaveText('Backup restored');
  await expect(backupButton(page, 'Replace everything')).toHaveCount(0);

  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByTestId('left-figure')).toHaveText('$2,075.00');
}
