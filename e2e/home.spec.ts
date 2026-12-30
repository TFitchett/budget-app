import { expect, test, type Locator, type Page } from '@playwright/test';
import { firstRun, seed } from './helpers';

const spending = (page: Page) => page.getByRole('region', { name: 'Spending by category' });
const donut = (page: Page) => spending(page).getByRole('img');

/** True when the element's text color is the theme's --danger color. */
async function wearsDanger(target: Locator): Promise<boolean> {
  return target.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger)';
    document.body.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(el).color === danger;
  });
}

test('a fresh month shows the full bucket and the empty state', async ({ page }) => {
  await firstRun(page);
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$0.00 spent of $1,800.00');
  await expect(page.getByText('14 days left')).toBeVisible();
  await expect(page.getByText('Nothing logged in March yet. Add your first expense.')).toBeVisible();
});

test('the previous month shows its own figures and no day counter', async ({ page }) => {
  await firstRun(page);
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
  await expect(page.getByText('days left')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'March 2027' })).toBeVisible();
});

test('the previous month shows its own bucket, spending and legend', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    bucketChanges: [{ month: '2027-02', amountCents: 150000 }, { month: '2027-03', amountCents: 180000 }],
    expenses: [
      { amountCents: 20000, category: 'Groceries', date: '2027-02-20' },
      { amountCents: 5000, category: 'Dining out', date: '2027-03-04' },
    ],
  });
  const rows = spending(page).getByRole('listitem');
  await expect(page.getByTestId('left-figure')).toHaveText('$1,750.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$50.00 spent of $1,800.00');
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveText(/^Dining out\s*\$50\.00\s*100%$/);

  await expect(page.locator('.summary .label')).toHaveText('Left to spend');

  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
  // A month that has ended says what was left over, not what is left to spend.
  await expect(page.locator('.summary .label')).toHaveText('Left over');
  await expect(page.getByRole('region', { name: 'Left over' })).toBeVisible();
  await expect(page.getByTestId('left-figure')).toHaveText('$1,300.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$200.00 spent of $1,500.00');
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toHaveText(/^Groceries\s*\$200\.00\s*100%$/);
});

test('the sections run in the approved order', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 1000, category: 'Groceries', date: '2027-03-17' }] });
  const order = await page.locator('main.home > *').evaluateAll((els) => els.map((el) =>
    el.getAttribute('aria-label') ?? el.querySelector('h1, h2')?.textContent ?? el.getAttribute('data-testid') ?? el.tagName));
  expect(order).toEqual(['March 2027', 'Left to spend', 'Spending by category', 'Savings', 'backup-line', 'Recent expenses']);
});

test('spending in three categories fills the summary, legend and donut', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 30000, category: 'Groceries', date: '2027-03-02' },
      { amountCents: 26850, category: 'Dining out', date: '2027-03-12' },
      { amountCents: 11218, category: 'Groceries', date: '2027-03-10' },
      { amountCents: 14132, category: 'Transport', date: '2027-03-15' },
      { amountCents: 5000, category: 'Groceries', date: '2027-02-20' }, // February: not counted
    ],
  });
  // 822.00 spent: 412.18 is 50.14%, 268.50 is 32.66%, 141.32 is 17.19%; largest remainder gives 50, 33, 17.
  await expect(page.getByTestId('left-figure')).toHaveText('$978.00');
  await expect(page.getByTestId('spent-line')).toHaveText('$822.00 spent of $1,800.00');
  const rows = spending(page).getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveText(/^Groceries\s*\$412\.18\s*50%$/);
  await expect(rows.nth(1)).toHaveText(/^Dining out\s*\$268\.50\s*33%$/);
  await expect(rows.nth(2)).toHaveText(/^Transport\s*\$141\.32\s*17%$/);
  await expect(donut(page)).toHaveAccessibleName('Spending by category: Groceries 50%, Dining out 33%, Transport 17%');
  await expect(spending(page)).toContainText('Spent$822.00');
  await expect(page.getByText('Nothing logged in March yet.')).toHaveCount(0);
});

test('over budget reads Over by, in the danger color with an icon, and keeps the day counter', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    expenses: [
      { amountCents: 100000, category: 'Groceries', date: '2027-03-03' },
      { amountCents: 88240, category: 'Dining out', date: '2027-03-11' },
    ],
  });
  const figure = page.getByTestId('left-figure');
  await expect(figure).toHaveText('Over by $82.40');
  expect(await wearsDanger(figure)).toBe(true);
  await expect(figure.locator('svg')).toHaveCount(1);
  // The label says Over budget; "Over by" is for screen readers, so the figure is the amount alone.
  await expect(page.locator('.summary .label')).toHaveText('Over budget');
  await expect(figure.getByText('Over by')).toHaveClass('vh');
  // One shape on both phones: the card is as tall at 402px as at 412px, the figure on one line.
  const shape = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    return page.locator('.summary').evaluate((card) => {
      const left = card.querySelector('.left')!;
      return { card: Math.round(card.getBoundingClientRect().height), lines: Math.round(left.getBoundingClientRect().height / parseFloat(getComputedStyle(left).fontSize)) };
    });
  };
  const narrow = await shape(402, 874);
  const wide = await shape(412, 915);
  expect(narrow).toEqual(wide);
  expect(narrow.lines).toBe(1);
  await expect(page.getByTestId('spent-line')).toHaveText('$1,882.40 spent of $1,800.00');
  // A progress bar's value stays within its range; the value text carries the real figures.
  const bar = page.getByRole('progressbar', { name: 'Spent of bucket' });
  await expect(bar).toHaveAttribute('aria-valuenow', '1800');
  await expect(bar).toHaveAttribute('aria-valuetext', '$1,882.40 of $1,800.00');
  await expect(page.getByTestId('bar-fill')).toHaveAttribute('style', /width:\s*100%/);
  await expect(page.getByText('14 days left')).toBeVisible();
});

test('nine categories fold the tail into Everything else and the legend lists all nine', async ({ page }) => {
  await firstRun(page);
  const amounts: [string, number][] = [
    ['Groceries', 90000], ['Dining out', 80000], ['Transport', 70000], ['Fun', 60000], ['Shopping', 50000],
    ['Health', 40000], ['Pets', 30000], ['Travel', 20000], ['Home', 100],
  ];
  await seed(page, {
    extraCategories: ['Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home'],
    expenses: amounts.map(([category, amountCents], i) => ({ category, amountCents, date: `2027-03-${String(i + 1).padStart(2, '0')}` })),
  });
  // Of 4,401.00: 20, 18, 16, 14, 11, 9, 7, 5 and 0 by largest remainder; the last three fold to 12.
  await expect(donut(page)).toHaveAccessibleName(
    'Spending by category: Groceries 20%, Dining out 18%, Transport 16%, Fun 14%, Shopping 11%, Health 9%, Everything else 12%',
  );
  await expect(donut(page).locator('circle[data-slice]')).toHaveCount(7);
  await expect(donut(page).locator('circle[data-slice]').last()).toHaveAttribute('data-slice', 'Everything else');
  // The legend says what the donut shows: six slices, the folded group with its count, then the
  // three categories in it, each with its own figures and no key. Every category is listed.
  const rows = spending(page).getByRole('listitem');
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0)).toHaveText(/^Groceries\s*\$900\.00\s*20%$/);
  await expect(rows.nth(6)).toHaveText(/^Everything else \(3\)\s*\$501\.00\s*12%$/);
  await expect(rows.nth(7)).toHaveText(/^Pets\s*\$300\.00\s*7%$/);
  await expect(rows.nth(8)).toHaveText(/^Travel\s*\$200\.00\s*5%$/);
  await expect(rows.nth(9)).toHaveText(/^Home\s*\$1\.00\s*<1%$/);
  await expect(rows.nth(6).locator('.key')).toHaveCount(1);
  for (const i of [7, 8, 9]) await expect(rows.nth(i).locator('.key')).toHaveCount(0);
  // A folded category wears the group's neutral key in Recent expenses.
  const keyOf = (row: Locator) => row.locator('.key').evaluate((el) => getComputedStyle(el).backgroundColor);
  const recentHome = page.getByRole('region', { name: 'Recent expenses' }).getByRole('listitem').filter({ hasText: 'Home' });
  const groupKey = await keyOf(rows.nth(6));
  expect(await keyOf(recentHome)).toBe(groupKey);
  expect(groupKey).not.toBe(await keyOf(rows.nth(0)));
});

test('the savings card shows the viewed month and its year, and opens Savings', async ({ page }) => {
  await firstRun(page);
  await seed(page, {
    sweeps: [
      { amountCents: 40000, date: '2027-03-05' },
      { amountCents: 80000, date: '2027-01-31' },
      { amountCents: 50000, date: '2026-12-31' }, // last year: in neither figure
    ],
  });
  const card = page.getByRole('link', { name: /^Savings/ });
  await expect(card).toHaveAttribute('href', '#/savings');
  await expect(card).toContainText('Saved in March$400.00');
  await expect(card).toContainText('Saved in 2027$1,200.00');
  // The card follows the viewed month: December 2026 shows that month and that year.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await expect(card).toContainText('Saved in December$500.00');
  await expect(card).toContainText('Saved in 2026$500.00');
  await card.click();
  await expect(page).toHaveURL(/#\/savings$/);
});

test('an empty app shows no backup line, since there is nothing to back up', async ({ page }) => {
  await firstRun(page);
  await expect(page.getByTestId('left-figure')).toHaveText('$1,800.00');
  await expect(page.getByTestId('backup-line')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Back up now/ })).toHaveCount(0);
  // One sweep is enough to have something worth keeping.
  await seed(page, { sweeps: [{ amountCents: 40000, date: '2027-03-05' }] });
  await expect(page.getByTestId('backup-line')).toHaveText(/^No backup yet\.?\s*Back up now$/);
});

test('the backup line ages and nudges at 30 days or with no backup', async ({ page }) => {
  await firstRun(page);
  await seed(page, { expenses: [{ amountCents: 1000, category: 'Groceries', date: '2027-03-17' }] });
  const line = page.getByTestId('backup-line');
  const nudge = page.getByRole('link', { name: /Back up now/ });

  await expect(line).toHaveText(/^No backup yet\.?\s*Back up now$/);
  await expect(nudge).toHaveAttribute('href', '#/backup');
  await expect(line.locator('svg.warn')).toHaveCount(1);

  await seed(page, { lastBackupAt: '2027-03-05' });
  await expect(line).toHaveText('Last backup 12 days ago');
  await expect(nudge).toHaveCount(0);
  await expect(line.locator('svg.warn')).toHaveCount(0);

  await seed(page, { lastBackupAt: '2027-02-05' });
  await expect(line).toHaveText(/^Last backup 40 days ago\.?\s*Back up now$/);
  await expect(nudge).toHaveAttribute('href', '#/backup');
  await expect(line.locator('svg.warn')).toHaveCount(1);

  await seed(page, { lastBackupAt: '2027-03-17' });
  await expect(line).toHaveText('Last backup today');
  await expect(nudge).toHaveCount(0);
});

test('recent entries show the latest five, newest first, with See all', async ({ page }) => {
  await firstRun(page);
  const noon17 = new Date(2027, 2, 17, 12).getTime();
  await seed(page, {
    expenses: [
      { amountCents: 3000, category: 'Transport', date: '2027-03-09', note: 'Bus pass' },
      { amountCents: 1250, category: 'Dining out', date: '2027-03-17', note: 'Lunch', createdAt: noon17 + 60_000 },
      { amountCents: 1000, category: 'Groceries', date: '2027-03-01', note: 'Oldest' },
      { amountCents: 4000, category: 'Groceries', date: '2027-03-12' },
      { amountCents: 6412, category: 'Groceries', date: '2027-03-17', note: 'Market', createdAt: noon17 },
      { amountCents: 2000, category: 'Dining out', date: '2027-03-03', note: 'Second' },
      { amountCents: 1840, category: 'Dining out', date: '2027-03-16', note: 'Dinner' },
    ],
  });
  const recent = page.getByRole('region', { name: 'Recent expenses' });
  const rows = recent.getByRole('listitem');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toHaveText(/^Dining out\s*Today, Lunch\s*\$12\.50$/);
  await expect(rows.nth(1)).toHaveText(/^Groceries\s*Today, Market\s*\$64\.12$/);
  await expect(rows.nth(2)).toHaveText(/^Dining out\s*Yesterday, Dinner\s*\$18\.40$/);
  await expect(rows.nth(3)).toHaveText(/^Groceries\s*Fri, Mar 12\s*\$40\.00$/);
  await expect(rows.nth(4)).toHaveText(/^Transport\s*Tue, Mar 9, Bus pass\s*\$30\.00$/);
  const seeAll = recent.getByRole('link', { name: 'See all' });
  await expect(seeAll).toHaveAttribute('href', '#/history');
  await seeAll.click();
  await expect(page).toHaveURL(/#\/history$/);
});

test('the view follows the current month across midnight on the last day', async ({ page }) => {
  await firstRun(page);
  await page.clock.setSystemTime(new Date(2027, 2, 31, 23, 59, 0));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'March 2027' })).toBeVisible();
  await expect(page.getByText('Day 31 of 31')).toBeVisible();
  await page.clock.runFor('02:00');
  await expect(page.getByRole('heading', { name: 'April 2027' })).toBeVisible();
  await expect(page.getByText('Day 1 of 30')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
});

test('a past month in view stays in view across midnight', async ({ page }) => {
  await firstRun(page);
  await page.clock.setSystemTime(new Date(2027, 2, 31, 23, 59, 0));
  await page.reload();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
  await page.clock.runFor('02:00');
  await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'March 2027' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'April 2027' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
});
