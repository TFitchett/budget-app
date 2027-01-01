import { expect, type Page } from '@playwright/test';
import type { BucketChange, Category, Expense, Settings, Sweep } from '../src/core/types';

export const FIXED_NOW = new Date(2027, 2, 17, 12, 0, 0); // 2027-03-17, local noon

export async function open(page: Page) {
  await page.clock.install({ time: FIXED_NOW });
  await page.goto('./');
}

export async function firstRun(page: Page, bucket = '1800', categories = ['Groceries', 'Dining out', 'Transport']) {
  await open(page);
  await page.getByLabel('Monthly bucket').fill(bucket);
  for (const name of categories) await page.getByRole('checkbox', { name }).check();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByTestId('left-figure')).toBeVisible();
}

export interface SeedExpense { amountCents: number; category: string; date: string; note?: string; createdAt?: number }
export interface SeedSweep { amountCents: number; date: string; note?: string; createdAt?: number }
export interface SeedInput {
  expenses?: SeedExpense[];
  sweeps?: SeedSweep[];
  /** Left as stored when omitted. */
  lastBackupAt?: string | null;
  /** Replaces the stored bucket changes when given. */
  bucketChanges?: BucketChange[];
  /** Added after the first-run categories, in this order. */
  extraCategories?: string[];
  /** Names of categories, first-run or extra, to store as archived. */
  archived?: string[];
}

/**
 * Writes records straight into the app's IndexedDB database after `firstRun`, then reloads, so a
 * test can reach a data state before the add-expense sheet exists. Category names map to ids.
 */
export async function seed(page: Page, input: SeedInput) {
  // createdAt defaults to local noon on the entry's date plus its position, so later entries sort later.
  const stamp = (date: string, i: number, given?: number) => given ?? new Date(`${date}T12:00:00`).getTime() + i;
  const expenses = (input.expenses ?? []).map((e, i) => ({
    id: `seed-expense-${i + 1}`, amountCents: e.amountCents, category: e.category, date: e.date, note: e.note ?? '', createdAt: stamp(e.date, i, e.createdAt),
  }));
  const sweeps: Sweep[] = (input.sweeps ?? []).map((s, i) => ({
    id: `seed-sweep-${i + 1}`, amountCents: s.amountCents, date: s.date, note: s.note ?? '', createdAt: stamp(s.date, i, s.createdAt),
  }));
  const payload = {
    expenses, sweeps,
    extraCategories: input.extraCategories ?? [],
    archived: input.archived ?? [],
    setBackup: input.lastBackupAt !== undefined,
    lastBackupAt: input.lastBackupAt ?? null,
    bucketChanges: input.bucketChanges ?? null,
  };

  await page.evaluate(async (p) => {
    const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await request(indexedDB.open('budget-app'));
    try {
      const readTx = db.transaction(['categories', 'settings'], 'readonly');
      const categories = await request(readTx.objectStore('categories').getAll() as IDBRequest<Category[]>);
      const settings = await request(readTx.objectStore('settings').get('settings') as IDBRequest<Settings | undefined>);
      if (!settings) throw new Error('seed runs after firstRun: no settings stored');

      let order = categories.reduce((max, c) => Math.max(max, c.order), -1) + 1;
      const added: Category[] = p.extraCategories.map((name, i) => {
        const o = order++;
        return { id: `seed-category-${i + 1}`, name, colorIndex: o % 8, order: o, archived: false };
      });
      const ids = new Map([...categories, ...added].map((c) => [c.name, c.id]));
      const expenseRecords: Expense[] = p.expenses.map(({ category, ...rest }) => {
        const categoryId = ids.get(category);
        if (!categoryId) throw new Error(`seed: no category named ${category}`);
        return { ...rest, categoryId };
      });

      const tx = db.transaction(['categories', 'expenses', 'sweeps', 'settings'], 'readwrite');
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      for (const c of added) tx.objectStore('categories').put(c);
      for (const c of [...categories, ...added]) {
        if (p.archived.includes(c.name)) tx.objectStore('categories').put({ ...c, archived: true });
      }
      for (const e of expenseRecords) tx.objectStore('expenses').put(e);
      for (const s of p.sweeps) tx.objectStore('sweeps').put(s);
      const nextSettings: Settings = {
        ...settings,
        ...(p.setBackup ? { lastBackupAt: p.lastBackupAt } : {}),
        ...(p.bucketChanges ? { bucketChanges: p.bucketChanges } : {}),
      };
      tx.objectStore('settings').put(nextSettings, 'settings');
      await done;
    } finally {
      db.close();
    }
  }, payload);

  await page.reload();
  // A budget without a bucket shows what was spent instead.
  await expect(page.getByTestId('left-figure').or(page.getByTestId('spent-figure'))).toBeVisible();
}

/** Every record in one IndexedDB store, sorted by id. */
async function storedRecords<T extends { id: string }>(page: Page, storeName: 'expenses' | 'sweeps' | 'categories'): Promise<T[]> {
  return page.evaluate(async (name) => {
    const request = <R>(req: IDBRequest<R>) => new Promise<R>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await request(indexedDB.open('budget-app'));
    try {
      const all = await request(db.transaction(name, 'readonly').objectStore(name).getAll() as IDBRequest<{ id: string }[]>);
      return all.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    } finally {
      db.close();
    }
  }, storeName) as Promise<T[]>;
}

/** Every expense record as IndexedDB holds it, sorted by id. */
export function storedExpenses(page: Page): Promise<Expense[]> {
  return storedRecords<Expense>(page, 'expenses');
}

/** Every sweep record as IndexedDB holds it, sorted by id. */
export function storedSweeps(page: Page): Promise<Sweep[]> {
  return storedRecords<Sweep>(page, 'sweeps');
}

/** Every category record as IndexedDB holds it, sorted by id. */
export function storedCategories(page: Page): Promise<Category[]> {
  return storedRecords<Category>(page, 'categories');
}

/** The settings record as IndexedDB holds it. */
export function storedSettings(page: Page): Promise<Settings> {
  return page.evaluate(async () => {
    const request = <R>(req: IDBRequest<R>) => new Promise<R>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await request(indexedDB.open('budget-app'));
    try {
      return await request(db.transaction('settings', 'readonly').objectStore('settings').get('settings') as IDBRequest<Settings>);
    } finally {
      db.close();
    }
  });
}

/**
 * Makes every IndexedDB put answer `ms` late, and every transaction report its commit `ms` late, so
 * a test can act while a write is still in flight. The commit delay covers writes that wait only for
 * the transaction, such as the store's category writes.
 */
export async function slowWrites(page: Page, ms = 1500) {
  await page.evaluate((delay) => {
    const addListener = EventTarget.prototype.addEventListener;
    IDBTransaction.prototype.addEventListener = function (this: IDBTransaction, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
      if (type !== 'complete' || typeof listener !== 'function') return addListener.call(this, type, listener, options);
      return addListener.call(this, type, (event: Event) => { setTimeout(() => listener.call(this, event), delay); }, options);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      const request = put.apply(this, args);
      const listen = request.addEventListener.bind(request);
      request.addEventListener = ((type: string, listener: EventListener, options?: AddEventListenerOptions) =>
        listen(type, type === 'success' ? (event: Event) => { setTimeout(() => listener.call(request, event), delay); } : listener, options)
      ) as typeof request.addEventListener;
      return request;
    };
  }, ms);
}

/** Types an amount on the app keypad. Digit and point taps sit outside the tap budget. */
export async function typeAmount(page: Page, amount: string) {
  for (const ch of amount) await page.getByRole('button', { name: ch === '.' ? 'Decimal point' : ch, exact: true }).click();
}

/** Fills an expense's title, which a save needs. */
export async function typeTitle(page: Page, title = 'Lunch') {
  await page.getByRole('dialog').getByLabel('Title').fill(title);
}
