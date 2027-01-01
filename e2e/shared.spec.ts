import { chromium, expect, test as base, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { SYNC_SERVER } from '../src/shared/config';
import { pairKeys, seal } from '../src/shared/seal';
import { firstRun, storedExpenses, typeAmount, typeTitle } from './helpers';
import { createPair, joinPair, openSharing, refresh, syncServer, tab } from './sync-server';

type Phones = { server: ReturnType<typeof syncServer>; alex: Page; sam: Page; code: string };
/** Two phones, set up and paired, each in a browser context of its own. */
async function pairedPhones(browser: Browser, contextOptions: BrowserContextOptions): Promise<Phones> {
  const server = syncServer();
  // Playwright cannot answer for the sync server in WebKit once a service worker controls the page.
  const options = { ...contextOptions, ...(browser.browserType().name() === 'webkit' ? { serviceWorkers: 'block' as const } : {}) };
  const contexts = await Promise.all([0, 1].map(() => browser.newContext(options)));
  await Promise.all(contexts.map((c) => server.attach(c)));
  const [alex, sam] = await Promise.all(contexts.map((c) => c.newPage())) as [Page, Page];
  await Promise.all([firstRun(alex), firstRun(sam, '1000', ['Groceries', 'Fun'])]);
  const code = await createPair(alex);
  await expect(alex.getByTestId('code')).toHaveText(/^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  await expect.poll(() => server.state.requests.some((r) => r.path === '/sync')).toBe(true);
  await joinPair(sam, code.toLowerCase().replaceAll('-', ' '));
  return { server, alex, sam, code };
}
const test = base.extend<{ phones: Phones }>({
  phones: async ({ browser, contextOptions }, use) => {
    const phones = await pairedPhones(browser, contextOptions);
    await use(phones);
    await Promise.all([phones.alex, phones.sam].map((p) => p.context().close()));
  },
});

const rows = (page: Page) => page.locator('main.shared').getByRole('list').getByRole('button');
const toast = (page: Page) => page.locator('.toast');
async function addShared(page: Page, amount: string, category: string, change?: () => Promise<void>) {
  await tab(page, 'Shared');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(page, amount);
  await typeTitle(page);
  await change?.();
  await page.getByRole('button', { name: category, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
const chip = (page: Page, name: string | RegExp) => page.getByRole('dialog').getByRole('button', { name });

test('a dinner paid by one lands half in each budget, and paying it off clears both balances', async ({ phones: { alex, sam } }) => {
  await tab(alex, 'Home');
  await alex.getByRole('button', { name: 'Add expense' }).click();
  await typeAmount(alex, '80');
  await typeTitle(alex, 'Birthday dinner');
  await expect(chip(alex, 'Shared')).toHaveAttribute('aria-pressed', 'false');
  await chip(alex, 'Shared').click();
  await expect(alex.getByRole('dialog')).toContainText('Your share $40.00, Sam\'s $40.00');
  await alex.getByRole('button', { name: 'Dining out', exact: true }).click();
  await expect(toast(alex)).toContainText('Added $40.00 to Dining out, your share of $80.00');
  await expect(alex.getByTestId('left-figure')).toHaveText('$1,760.00');
  await tab(alex, 'Shared');
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $40.00');

  await tab(sam, 'Shared');
  await refresh(sam);
  await expect(sam.getByTestId('balance')).toHaveText('You owe Alex $40.00');
  await expect(rows(sam)).toHaveAccessibleName('Birthday dinner, $80.00. Mar 17. Alex paid. Your share $40.00, Alex\'s $40.00.');
  await tab(sam, 'Home');
  await expect(sam.getByTestId('left-figure')).toHaveText('$960.00');

  await tab(sam, 'Shared');
  await sam.getByRole('button', { name: 'Mark as paid off' }).click();
  await expect(sam.getByRole('dialog')).toContainText('You paid Alex');
  await sam.getByRole('button', { name: 'Mark $40.00 as paid' }).click();
  await expect(toast(sam)).toContainText('Marked $40.00 as paid off');
  await expect(sam.getByTestId('balance')).toHaveText('All settled');
  await refresh(alex);
  await expect(alex.getByTestId('balance')).toHaveText('All settled');
  await expect(rows(alex).first()).toHaveAccessibleName('Paid off, $40.00. Mar 17. Sam paid you.');
  await tab(sam, 'Home');
  await expect(sam.getByTestId('left-figure')).toHaveText('$960.00');
});

test('the split can be a percent or dollars, typed for either person, and who paid can change', async ({ phones: { alex, sam } }) => {
  await addShared(alex, '100', 'Groceries', async () => {
    await chip(alex, /^Split/).click();
    await alex.getByLabel('Sam\'s share in percent').fill('30');
    await expect(alex.getByLabel('Your share in percent')).toHaveValue('70');
    await expect(alex.getByRole('dialog')).toContainText('Your share $70.00, Sam\'s $30.00');
    await alex.getByLabel('Sam\'s share in percent').fill('130');
    await expect(alex.getByRole('dialog')).toContainText('Enter a percent from 0 to 100.');
    await expect(alex.getByRole('button', { name: 'Groceries', exact: true })).toBeDisabled();
    await alex.getByLabel('Sam\'s share in percent').fill('30');
    await alex.getByRole('button', { name: /^Split by percent/ }).click();
    await expect(alex.getByLabel('Your share in dollars')).toHaveValue('70');
    await alex.getByLabel('Your share in dollars').fill('62.25');
    await expect(alex.getByLabel('Sam\'s share in dollars')).toHaveValue('37.75');
    await alex.keyboard.press('Escape');
    await expect(alex.getByRole('dialog')).toBeVisible();
    await chip(alex, /^Paid by/).click();
    await expect(chip(alex, /^Paid by/)).toContainText('Sam paid');
  });
  await expect(alex.getByTestId('balance')).toHaveText('You owe Sam $62.25');
  await tab(sam, 'Shared');
  await refresh(sam);
  await expect(sam.getByTestId('balance')).toHaveText('Alex owes you $62.25');
});

test('either phone edits or deletes, History opens the shared one, and Undo travels too', async ({ phones: { alex, sam } }) => {
  await addShared(alex, '80', 'Groceries');
  await tab(sam, 'History');
  await refresh(sam);
  const row = sam.locator('main.history').getByRole('list').getByRole('button');
  await expect(row).toHaveAccessibleName('Lunch, Groceries, $40.00');
  await row.click();
  await expect(sam.getByRole('dialog', { name: 'Edit shared expense' })).toBeVisible();
  await expect(sam.getByTestId('sheet-amount')).toHaveText('$80');
  await sam.getByRole('button', { name: 'Backspace' }).click();
  await sam.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(sam, '90');
  await sam.getByRole('button', { name: 'Fun', exact: true }).click();
  await sam.getByRole('button', { name: 'Save changes' }).click();
  await expect(row).toHaveAccessibleName('Lunch, Fun, $45.00');
  await expect(row).toBeFocused();

  await refresh(alex);
  await expect(rows(alex)).toHaveAccessibleName(/^Lunch, \$90\.00/);
  await rows(alex).click();
  await alex.getByRole('button', { name: 'Delete' }).click();
  await expect(alex.getByTestId('balance')).toHaveText('All settled');
  await refresh(sam);
  await expect(row).toHaveCount(0);
  await toast(alex).getByRole('button', { name: 'Undo' }).click();
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $45.00');
  await refresh(sam);
  await expect(row).toHaveAccessibleName('Lunch, Groceries, $45.00');
});

test('a share added without a connection waits, says so, survives a restart and then goes out', async ({ phones: { server, alex, sam } }) => {
  server.state.online = false;
  await addShared(alex, '20', 'Transport');
  await expect(alex.locator('main.shared')).toContainText('Not connected. Changes wait on this phone.');
  await alex.reload();
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $10.00');
  server.state.online = true;
  await alex.getByRole('button', { name: 'Sync now' }).click();
  await expect(alex.locator('main.shared')).toContainText('Last synced at');
  await tab(sam, 'Shared');
  await refresh(sam);
  await expect(sam.getByTestId('balance')).toHaveText('You owe Alex $10.00');
  expect((await storedExpenses(sam)).map((e) => e.amountCents)).toEqual([1000]);
});

test('a code whose answer was lost is sent again, not replaced', async ({ browser, browserName, contextOptions }) => {
  const server = syncServer();
  const context = await browser.newContext({ ...contextOptions, ...(browserName === 'webkit' ? { serviceWorkers: 'block' as const } : {}) });
  const page = await context.newPage();
  await server.attach(context);
  // The first claim reaches the server, and its answer never comes back.
  let lost = 0;
  await context.route(`${SYNC_SERVER}/pair`, async (route) => {
    if (lost++ > 0 || route.request().method() !== 'POST') return route.fallback();
    await server.claim(route.request().headers()['authorization']!);
    return route.abort('connectionreset');
  });
  await firstRun(page);
  await openSharing(page);
  await page.getByLabel('Your name').fill('Alex');
  await page.getByLabel('The other person\'s name').fill('Sam');
  await page.getByRole('button', { name: 'Create a pairing code' }).click();
  await expect(page.locator('main')).toContainText('Could not reach the server.');
  await page.reload();
  await page.getByLabel('Your name').fill('Alex');
  await page.getByLabel('The other person\'s name').fill('Sam');
  await page.getByRole('button', { name: 'Create a pairing code' }).click();
  await expect(page.getByRole('heading', { name: 'Sharing with Sam' })).toBeVisible();
  await context.close();
});

test('part of the balance can be paid, more than it cannot, and a payoff can be deleted', async ({ phones: { alex } }) => {
  await addShared(alex, '80', 'Groceries');
  await alex.getByRole('button', { name: 'Mark as paid off' }).click();
  await typeAmount(alex, '0');
  await expect(alex.getByRole('dialog')).toContainText('The balance is $40.00. Enter that or less.');
  await expect(alex.getByRole('button', { name: 'Mark $400.00 as paid' })).toBeDisabled();
  for (let i = 0; i < 3; i++) await alex.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(alex, '15');
  await alex.getByRole('button', { name: 'Mark $15.00 as paid' }).click();
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $25.00');
  await rows(alex).first().click();
  await alex.getByRole('dialog', { name: 'Edit payoff' }).getByRole('button', { name: 'Delete' }).click();
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $40.00');
});

test('nothing readable leaves the phone, and a third phone or a wrong code gets nothing', async ({ phones: { server, alex, code }, browser, contextOptions }) => {
  await addShared(alex, '80', 'Dining out');
  await expect(alex.locator('main.shared')).toContainText('Last synced at');
  const sent = server.state.requests.map((r) => r.body).join('\n');
  for (const secret of ['Alex', 'Sam', 'Dining', 'Lunch', '8000', '4000', code, code.replaceAll('-', '')]) expect(sent).not.toContain(secret);

  const context = await browser.newContext(contextOptions);
  await server.attach(context);
  const third = await context.newPage();
  await firstRun(third);
  await openSharing(third);
  await third.getByLabel('Pairing code').fill('ABC');
  await third.getByRole('button', { name: 'Connect' }).click();
  await expect(third.locator('main')).toContainText('A code has 20 letters and digits.');
  await third.getByLabel('Pairing code').fill('0'.repeat(20));
  await third.getByRole('button', { name: 'Connect' }).click();
  await expect(third.locator('main')).toContainText('No pair has that code.');
  await third.getByLabel('Your name').fill('Eve');
  await third.getByLabel('The other person\'s name').fill('Mallory');
  await third.getByRole('button', { name: 'Create a pairing code' }).click();
  await expect(third.locator('main')).toContainText('The server already belongs to a pair of phones.');
  await context.close();
});

test('stopping keeps every expense and hides the tab; the code joins again', async ({ phones: { server, alex, code } }) => {
  await addShared(alex, '80', 'Groceries');
  await openSharing(alex);
  await alex.getByRole('button', { name: 'Stop sharing on this phone' }).click();
  await expect(alex.locator('main')).toContainText('You need the pairing code to join again.');
  await alex.getByRole('button', { name: 'Stop sharing on this phone' }).click();
  await expect(alex.getByRole('heading', { name: 'Join the other phone' })).toBeVisible();
  await expect(alex.getByRole('navigation').getByRole('link', { name: 'Shared', exact: true })).toHaveCount(0);
  await tab(alex, 'Home');
  await expect(alex.getByTestId('left-figure')).toHaveText('$1,760.00');
  // History still opens it as the shared expense it is, and the change goes out on joining again.
  await tab(alex, 'History');
  await alex.locator('main.history').getByRole('list').getByRole('button').click();
  await expect(alex.getByRole('dialog', { name: 'Edit shared expense' })).toBeVisible();
  await alex.getByRole('button', { name: 'Backspace' }).click();
  await alex.getByRole('button', { name: 'Backspace' }).click();
  await typeAmount(alex, '60');
  await alex.getByRole('button', { name: 'Save changes' }).click();
  await tab(alex, 'Home');
  await expect(alex.getByTestId('left-figure')).toHaveText('$1,770.00');
  const before = server.state.requests.length;
  await alex.reload();
  await expect(alex.getByTestId('left-figure')).toBeVisible();
  expect(server.state.requests.slice(before).filter((r) => r.path === '/sync')).toEqual([]);
  await joinPair(alex, code, 'Alex');
  await tab(alex, 'Shared');
  await expect(alex.getByTestId('balance')).toHaveText('Sam owes you $30.00');
  expect(await storedExpenses(alex)).toHaveLength(1);
});

test('a notification says who, what and your share, or only who when the details are hidden', async ({ browserName, contextOptions }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test deliver a push.');
  // The full browser: the headless shell the other tests use has no notifications.
  const full = await chromium.launch({ channel: 'chromium' });
  const { sam, code } = await pairedPhones(full, contextOptions);
  await sam.context().grantPermissions(['notifications']);
  await sam.evaluate(async () => { await navigator.serviceWorker.ready; });
  const cdp = await sam.context().newCDPSession(sam);
  const registration = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => { if (registrations[0]) resolve(registrations[0].registrationId); });
  });
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registration;
  const { key } = await pairKeys(code.replaceAll('-', ''));
  const deliver = async (data: string) => cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:4317', registrationId, data });
  const shown = () => sam.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.body));
  const notice = { id: 'x1', kind: 'added', who: 'Alex', what: 'Dinner', cents: 123456, shareCents: 61728 };

  await deliver(await seal(key, 'notice', notice));
  await expect.poll(shown).toEqual(['Alex added Dinner, $1,234.56. Your share is $617.28.']);
  await deliver(await seal(key, 'notice', notice)); // a repeat replaces the first
  await deliver(await seal(key, 'notice', { ...notice, id: 'x2', kind: 'paid' }));
  await expect.poll(async () => (await shown()).sort()).toEqual(['Alex added Dinner, $1,234.56. Your share is $617.28.', 'Alex marked $1,234.56 as paid off.']);
  await deliver('unreadable');
  await expect.poll(shown).toContain('A shared expense changed.');

  await sam.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('budget-app'); q.onsuccess = () => r(q.result); });
    const store = db.transaction('settings', 'readwrite').objectStore('settings');
    await new Promise<void>((r) => { const q = store.get('link'); q.onsuccess = () => { store.put({ ...q.result, hideDetails: true }, 'link').onsuccess = () => r(); }; });
    db.close();
  });
  await deliver(await seal(key, 'notice', { ...notice, id: 'x3' }));
  await expect.poll(shown).toContain('Alex added a shared expense.');
  await full.close();
});

test('a paired session breaks no rule of the policy and contacts only the app and its server', async ({ phones: { alex } }) => {
  const problems: string[] = [];
  const origins = new Set<string>();
  alex.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  alex.on('pageerror', (e) => problems.push(e.message));
  alex.context().on('request', (r) => { origins.add(new URL(r.url()).origin); });
  await alex.reload();
  await addShared(alex, '12.34', 'Groceries');
  await expect(alex.locator('main.shared')).toContainText('Last synced at');
  expect(problems).toEqual([]);
  expect([...origins].sort()).toEqual(['http://localhost:4317', SYNC_SERVER].sort());
});
