import { devices, expect, test, type Page } from '@playwright/test';
import { firstRun, open, seed, typeAmount, type SeedExpense, type SeedInput } from './helpers';
import { createPair, openSharing, syncServer, tab } from './sync-server';
import { twoVersions } from './versions';

/**
 * The design captures, run by `npm run shots` (playwright.shots.config.ts) and skipped by the default
 * `npm run e2e`. Each test reaches one state, then `shoot` saves it to design/build/ in light and
 * dark at 402x874 and 412x915 (and, for the tightest screens, in light at 360x640), once fonts are
 * ready and every animation and transition has finished. `open` installs the fixed clock the other
 * specs use (Mar 17, 2027). All figures are invented samples.
 */

const SIZES = [{ width: 402, height: 874 }, { width: 412, height: 915 }];
const SMALL = { width: 360, height: 640 };
const THEMES = ['light', 'dark'] as const;

interface ShootOptions {
  /** Scroll to the foot of the page before each capture. */
  bottom?: boolean;
  /** Also capture at 360x640, in light. */
  small?: boolean;
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
}

async function capture(page: Page, name: string, size: { width: number; height: number }, theme: 'light' | 'dark', options: ShootOptions) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
  await page.setViewportSize(size);
  if (options.bottom) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await settle(page);
  await page.screenshot({ path: `design/build/${name}-${size.width}x${size.height}-${theme}.png`, animations: 'disabled', caret: 'hide' });
}

/** Saves the page as it stands, in every theme and size. */
async function shoot(page: Page, name: string, options: ShootOptions = {}) {
  for (const theme of THEMES) {
    for (const size of SIZES) await capture(page, name, size, theme, options);
  }
  if (options.small) await capture(page, name, SMALL, 'light', options);
  // Back to the project's own size for the next step of the test.
  await page.setViewportSize(SIZES[1]!);
}

/** Holds a toast on screen while it is captured: its 5-second timer cannot fire while the clock is paused. */
async function shootHeld(page: Page, name: string) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 50);
  await shoot(page, name);
  await page.clock.resume();
}

const main = (page: Page) => page.locator('main');
const sheet = (page: Page) => page.getByRole('dialog');
const toast = (page: Page) => page.locator('.toast .body');

/** The figures of the approved Home mockup: $1,187.40 spent of $1,800.00 on Mar 17, 2027. */
const MOCKUP_CATEGORIES = ['Groceries', 'Dining out', 'Fun', 'Transport', 'Shopping', 'Health', 'Pets'];
const MOCKUP_EXPENSES: SeedExpense[] = [
  { amountCents: 12920, category: 'Groceries', date: '2027-03-02' },
  { amountCents: 10000, category: 'Transport', date: '2027-03-01', note: 'Transit pass' },
  { amountCents: 3000, category: 'Pets', date: '2027-03-04' },
  { amountCents: 9836, category: 'Groceries', date: '2027-03-06' },
  { amountCents: 15800, category: 'Dining out', date: '2027-03-07', note: 'Birthday dinner' },
  { amountCents: 5200, category: 'Health', date: '2027-03-09', note: 'Pharmacy' },
  { amountCents: 12050, category: 'Groceries', date: '2027-03-10' },
  { amountCents: 9740, category: 'Shopping', date: '2027-03-11' },
  { amountCents: 18600, category: 'Fun', date: '2027-03-12', note: 'Concert tickets' },
  { amountCents: 9210, category: 'Dining out', date: '2027-03-13' },
  { amountCents: 4132, category: 'Transport', date: '2027-03-15' },
  { amountCents: 6412, category: 'Groceries', date: '2027-03-16' },
  { amountCents: 1840, category: 'Dining out', date: '2027-03-17', note: 'lunch' },
];
const MOCKUP: SeedInput = {
  expenses: MOCKUP_EXPENSES,
  sweeps: [{ amountCents: 40000, date: '2027-03-01' }, { amountCents: 80000, date: '2027-01-31' }],
  lastBackupAt: '2027-03-05',
};

async function mockupPhone(page: Page, extra: Partial<SeedInput> = {}) {
  await firstRun(page, '1800', MOCKUP_CATEGORIES);
  await seed(page, { ...MOCKUP, ...extra, expenses: [...MOCKUP_EXPENSES, ...(extra.expenses ?? [])] });
  await expect(page.getByTestId('left-figure')).toHaveText(extra.expenses ? /./ : '$612.60');
}

const ALL_CATEGORIES = ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions'];

async function toSettings(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
}
async function toCategories(page: Page) {
  await toSettings(page);
  await page.getByRole('link', { name: /^Categories/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
}
async function toBackup(page: Page) {
  await toSettings(page);
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Backup' })).toBeVisible();
}
async function toHistory(page: Page) {
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.locator('main.history')).toBeVisible();
}
async function toSavings(page: Page) {
  await page.getByRole('link', { name: /^Savings/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Savings' })).toBeVisible();
}

/** Stubs the Storage API, then reopens Backup by in-app navigation, which keeps the stub. */
async function storage(page: Page, persisted: boolean) {
  await page.evaluate((p) => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => p, persist: async () => p } });
  }, persisted);
  await main(page).getByRole('button', { name: 'Back to Settings' }).click();
  await page.getByRole('link', { name: /^Backup/ }).click();
  await expect(page.getByText(persisted ? 'Storage protected' : 'Storage not protected', { exact: true })).toBeVisible();
}

/** A backup another phone made on Mar 10, 2027, with a $1,500.00 bucket. */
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

test.describe('@shots', () => {
  test('first run', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Set up your budget' })).toBeVisible();
    await shoot(page, 'firstrun-empty');

    await page.getByLabel('Monthly bucket').fill('0');
    await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
    await shoot(page, 'firstrun-error');

    await page.getByLabel('Monthly bucket').fill('1800');
    for (const name of ['Groceries', 'Dining out', 'Transport', 'Fun']) await page.getByRole('checkbox', { name }).check();
    await page.getByLabel('Add your own').fill('Coffee');
    await page.getByRole('button', { name: 'Add category' }).click();
    await shoot(page, 'firstrun-filled');
  });

  test('home with the mockup figures, scrolled, and with the save toast', async ({ page }) => {
    await mockupPhone(page);
    await shoot(page, 'home-mockup');
    await shoot(page, 'home-bottom', { bottom: true });

    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '12.50');
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(toast(page)).toContainText('Added $12.50 to Groceries');
    await expect(sheet(page)).toHaveCount(0);
    await shootHeld(page, 'home-toast');
  });

  test('home empty', async ({ page }) => {
    await firstRun(page);
    await shoot(page, 'home-empty');
  });

  test('home over budget', async ({ page }) => {
    await mockupPhone(page, { expenses: [{ amountCents: 74460, category: 'Shopping', date: '2027-03-14', note: 'New phone' }] });
    await expect(page.getByTestId('left-figure')).toHaveText('Over by $132.00');
    await shoot(page, 'home-over');
  });

  test('home with nine categories and a long name', async ({ page }) => {
    await firstRun(page, '4800', ['Groceries', 'Dining out', 'Transport']);
    const amounts: [string, number][] = [
      ['Groceries', 90000], ['Dining out', 80000], ['Transport', 70000], ['Fun', 60000], ['Shopping', 50000],
      ['Health', 40000], ['Pets', 30000], ['Travel', 20000], ['Home', 100],
    ];
    await seed(page, {
      extraCategories: ['Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home'],
      expenses: amounts.map(([category, amountCents], i) => ({ category, amountCents, date: `2027-03-${String(i + 1).padStart(2, '0')}` })),
      lastBackupAt: '2027-03-15',
    });
    await shoot(page, 'home-nine');
  });

  test('home with a 24-character category name', async ({ page }) => {
    await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport']);
    await seed(page, {
      extraCategories: ['Kids activities and camp'],
      expenses: [
        { amountCents: 41218, category: 'Groceries', date: '2027-03-02' },
        { amountCents: 26850, category: 'Kids activities and camp', date: '2027-03-08' },
        { amountCents: 14132, category: 'Transport', date: '2027-03-10' },
        { amountCents: 9200, category: 'Dining out', date: '2027-03-12' },
      ],
      lastBackupAt: '2027-03-15',
    });
    await shoot(page, 'home-long-name');
  });

  test('home in a past month and an upcoming month', async ({ page }) => {
    await mockupPhone(page, {
      expenses: [
        { amountCents: 38000, category: 'Groceries', date: '2027-02-10' },
        { amountCents: 21000, category: 'Dining out', date: '2027-02-14', note: 'Dinner out' },
        { amountCents: 9000, category: 'Transport', date: '2027-02-20' },
        { amountCents: 120000, category: 'Fun', date: '2027-04-02', note: 'Festival pass, booked ahead' },
      ],
    });
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
    await shoot(page, 'home-past');
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect(page.getByRole('heading', { name: 'April 2027' })).toBeVisible();
    await shoot(page, 'home-upcoming');
  });

  test('home with the update banner', async ({ browser }) => {
    const versions = await twoVersions();
    const { defaultBrowserType: _, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext({ ...pixel, deviceScaleFactor: 2, baseURL: versions.url, serviceWorkers: 'allow' });
    try {
      const page = await context.newPage();
      await firstRun(page, '1800', MOCKUP_CATEGORIES);
      await seed(page, MOCKUP);
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await page.reload();
      await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? null)).toBe('activated');
      versions.release();
      await page.reload();
      await expect(page.getByRole('status').filter({ hasText: 'Update ready' })).toBeVisible();
      await shoot(page, 'home-update');
    } finally {
      await context.close();
      await versions.close();
    }
  });

  test('add sheet', async ({ page }) => {
    await mockupPhone(page);
    await page.getByRole('button', { name: 'Add expense' }).click();
    await expect(sheet(page)).toBeVisible();
    await shoot(page, 'sheet-add-empty', { small: true });

    await typeAmount(page, '12.50');
    await shoot(page, 'sheet-add-typed', { small: true });

    await sheet(page).getByRole('button', { name: /^Date/ }).click();
    await expect(sheet(page).getByRole('group', { name: 'Date' })).toBeVisible();
    await shoot(page, 'sheet-add-date');
    await sheet(page).getByRole('button', { name: 'Yesterday' }).click();

    await sheet(page).getByRole('button', { name: 'Add note' }).click();
    await sheet(page).getByLabel('Note').fill('Lunch with Sam');
    await shoot(page, 'sheet-add-note');
    await page.keyboard.press('Enter');

    await page.evaluate(() => {
      IDBObjectStore.prototype.put = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); };
    });
    await page.getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(sheet(page).getByRole('alert')).toHaveText('Could not save. Try again.');
    await shoot(page, 'sheet-add-failed');
  });

  test('add sheet with twelve categories', async ({ page }) => {
    await firstRun(page, '1800', ALL_CATEGORIES);
    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '12.50');
    await shoot(page, 'sheet-add-twelve', { small: true });
  });

  test('add sheet with a 24-character single word', async ({ page }) => {
    await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets']);
    await seed(page, { extraCategories: ['Extraordinarilylongwords'], lastBackupAt: '2027-03-15' });
    await page.getByRole('button', { name: 'Add expense' }).click();
    await typeAmount(page, '12.50');
    await shoot(page, 'sheet-add-long-word', { small: true });
  });

  test('history, its empty month, a long note, and the edit sheet', async ({ page }) => {
    await mockupPhone(page, {
      expenses: [{
        amountCents: 2275, category: 'Shopping', date: '2027-03-14',
        note: 'Birthday card and wrapping paper for Maya, plus the little ceramic plant pot she liked at the market stall on Saturday morning',
      }],
    });
    await toHistory(page);
    await shoot(page, 'history');
    await page.locator('main.history').getByRole('button', { name: /Birthday card/ }).scrollIntoViewIfNeeded();
    await shoot(page, 'history-long-note', { bottom: false });

    await page.locator('main.history').getByRole('button', { name: /^Dining out, lunch/ }).click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await shoot(page, 'sheet-edit-unchanged', { small: true });
    await page.getByRole('button', { name: 'Backspace' }).click();
    await typeAmount(page, '5');
    await sheet(page).getByRole('button', { name: 'Groceries', exact: true }).click();
    await expect(sheet(page).getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await shoot(page, 'sheet-edit-changed', { small: true });
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(sheet(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.getByText('Nothing logged in January.')).toBeVisible();
    await shoot(page, 'history-empty');
  });

  test('savings and the sweep sheet', async ({ page }) => {
    const sweeps = [
      ...['01', '02', '03'].map((m) => ({ amountCents: 40000, date: `2027-${m}-01` })),
      ...['03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m, i) => ({ amountCents: 25000 + i * 2500, date: `2026-${m}-28`, note: i === 9 ? 'Year-end bonus' : '' })),
    ];
    await firstRun(page);
    await seed(page, { sweeps, lastBackupAt: '2027-03-15' });
    await toSavings(page);
    await shoot(page, 'savings');

    await page.getByRole('button', { name: 'Add sweep' }).click();
    await typeAmount(page, '400');
    await shoot(page, 'sheet-sweep-add');
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(sheet(page)).toHaveCount(0);

    await main(page).locator('[data-sweep]').first().click();
    await expect(sheet(page)).toBeVisible();
    await shoot(page, 'sheet-sweep-edit');
  });

  test('savings empty', async ({ page }) => {
    await firstRun(page);
    await toSavings(page);
    await shoot(page, 'savings-empty');
  });

  test('without a bucket: setup, home and settings', async ({ page }) => {
    await open(page);
    await page.getByRole('checkbox', { name: 'Just track my spending' }).check();
    for (const name of ['Groceries', 'Transport']) await page.getByRole('checkbox', { name }).check();
    await shoot(page, 'nobucket-setup', { small: true });
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByTestId('spent-figure')).toBeVisible();
    await seed(page, { expenses: [{ amountCents: 8412, category: 'Groceries', date: '2027-03-15' }, { amountCents: 2650, category: 'Transport', date: '2027-03-12' }] });
    await expect(page.getByTestId('spent-figure')).toHaveText('$110.62');
    await shoot(page, 'nobucket-home', { small: true });
    await toSettings(page);
    await shoot(page, 'nobucket-settings', { small: true });
  });

  test('settings', async ({ page }) => {
    await mockupPhone(page);
    await toSettings(page);
    await shoot(page, 'settings');

    await page.getByLabel('Monthly bucket').fill('18OO');
    await expect(page.getByText('Enter an amount above zero, such as 1800.')).toBeVisible();
    await shoot(page, 'settings-invalid');

    await page.getByLabel('Monthly bucket').fill('2000');
    await page.getByRole('button', { name: 'Save bucket' }).click();
    await expect(toast(page)).toContainText('Bucket set to $2,000.00 a month');
    await shootHeld(page, 'settings-saved');
  });

  test('categories', async ({ page }) => {
    await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Gifts']);
    await seed(page, { archived: ['Travel', 'Gifts'], lastBackupAt: '2027-03-15' });
    await toCategories(page);
    await shoot(page, 'categories', { small: true });

    await page.getByRole('button', { name: 'Rename Groceries' }).click();
    await shoot(page, 'categories-rename');

    await page.getByLabel('Name for Groceries').fill('Dining out');
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(main(page).locator('.field-error')).toBeVisible();
    await shoot(page, 'categories-rename-error');
  });

  test('categories after a short setup, two suggestions added', async ({ page }) => {
    await firstRun(page, '1800', ['Groceries']);
    await toCategories(page);
    for (const name of ['Dining out', 'Transport']) await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: 'Transport, added' })).toBeVisible();
    await shoot(page, 'categories-suggestions', { small: true });
  });

  test('backup idle, paste, refusal and copy fallback', async ({ page }) => {
    await mockupPhone(page, { lastBackupAt: '2027-03-15' });
    await toBackup(page);
    await storage(page, false);
    await shoot(page, 'backup');

    await page.getByRole('button', { name: 'Paste backup text' }).click();
    await shoot(page, 'backup-paste', { bottom: true });
    await main(page).getByLabel('Backup text', { exact: true }).fill('{"note": "not a backup"}');
    await page.getByRole('button', { name: 'Check backup' }).click();
    await expect(main(page).locator('.refusal')).toBeVisible();
    await shoot(page, 'backup-refusal', { bottom: true });

    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => { throw new DOMException('Write denied', 'NotAllowedError'); } });
    });
    await page.getByRole('button', { name: 'Copy backup as text' }).click();
    await expect(main(page).getByLabel('Backup text to copy')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await main(page).getByLabel('Backup text to copy').scrollIntoViewIfNeeded();
    await shoot(page, 'backup-copy-failed');
  });

  test('backup stale, storage protected, and the review step', async ({ page }) => {
    await mockupPhone(page, { lastBackupAt: '2027-01-20' });
    await shoot(page, 'home-stale-backup');
    await toBackup(page);
    await storage(page, true);
    await shoot(page, 'backup-stale-protected');

    await page.locator('#backup-file').setInputFiles({ name: 'budget-backup-2027-03-10.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sampleBackup())) });
    await expect(page.getByRole('heading', { name: "Replace this phone's budget?" })).toBeFocused();
    await expect(main(page).getByText(/^Removes all /)).toBeVisible();
    await expect(main(page).getByText(/^Monthly bucket:/)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shoot(page, 'backup-review', { small: true });
  });

  test('shared expenses', async ({ page, context }) => {
    await syncServer().attach(context);
    await firstRun(page, '1800', ['Groceries', 'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets']);
    await openSharing(page);
    await shoot(page, 'sharing-start');
    await page.getByRole('navigation').getByRole('link', { name: 'Home' }).click();
    await createPair(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shoot(page, 'sharing-paired');
    const add = async (amount: string, category: string, note: string, change?: () => Promise<void>) => {
      await tab(page, 'Shared');
      await page.getByRole('button', { name: 'Add expense' }).click();
      await typeAmount(page, amount);
      await page.getByRole('button', { name: 'Add note' }).click();
      await page.getByLabel('Note').fill(note);
      await page.keyboard.press('Enter');
      await change?.();
      await sheet(page).getByRole('button', { name: category, exact: true }).click();
      await expect(sheet(page)).toHaveCount(0);
    };
    await add('142.37', 'Groceries', 'Power bill', async () => {
      await shoot(page, 'shared-add', { small: true });
      await sheet(page).getByRole('button', { name: /^Split/ }).click();
      await page.getByLabel('Your share in percent').fill('60');
      await shoot(page, 'shared-split', { small: true });
      await page.keyboard.press('Enter');
    });
    await add('80', 'Dining out', 'Dinner', async () => { await sheet(page).getByRole('button', { name: /^Paid by/ }).click(); });
    await page.getByRole('button', { name: 'Mark as paid off' }).click();
    await shoot(page, 'shared-payoff');
    await sheet(page).getByRole('button', { name: /as paid$/ }).click();
    await add('36.5', 'Fun', 'Movie tickets');
    await expect(toast(page)).toHaveCount(0, { timeout: 8000 });
    await shoot(page, 'shared-list', { small: true });
    await page.locator('[data-shared]').filter({ hasText: 'Power bill' }).click();
    await shoot(page, 'shared-edit', { small: true });
  });
});
