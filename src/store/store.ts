import { openDB, type DBSchema, type IDBPTransaction } from 'idb';
import { DEFAULT_SETTINGS, type AppData, type Category, type Expense, type Settings, type Sweep } from '../core/types';

interface BudgetDB extends DBSchema {
  expenses: { key: string; value: Expense };
  sweeps: { key: string; value: Sweep };
  categories: { key: string; value: Category };
  // Two records: the settings under 'settings', and the generation (a string) under 'generation'.
  settings: { key: string; value: Settings | string };
}

type StoreName = 'expenses' | 'sweeps' | 'categories' | 'settings';
type WriteTx = IDBPTransaction<BudgetDB, StoreName[], 'readwrite'>;

const SETTINGS_KEY = 'settings';
const GENERATION_KEY = 'generation';

/**
 * What a guarded write expects the store to be: the generation this copy of the app last read.
 * `replaceAll` (setup and every restore) stamps a fresh generation, so a copy still holding the data
 * from before a restore in another window cannot write over the restored data.
 */
export interface Guard { generation: string | null }

/** A guarded write found a different generation in the store: the data was replaced since this copy read it. */
export class StaleWrite extends Error {
  constructor() {
    super('The store was replaced since this copy read it');
    this.name = 'StaleWrite';
  }
}

/** A guarded expense names a category the store does not hold. */
export class MissingCategory extends Error {
  constructor(readonly categoryId: string) {
    super(`No category with id ${categoryId}`);
    this.name = 'MissingCategory';
  }
}

export interface Store {
  loadAll(): Promise<AppData>;
  /** Everything, with the generation it belongs to (null before the first `replaceAll`), in one read. */
  load(): Promise<{ data: AppData; generation: string | null }>;
  /**
   * Writes the expense. Given a guard, one transaction over expenses, categories and settings first
   * refuses a stale generation (`StaleWrite`), then an expense whose category the store does not
   * hold (`MissingCategory`), and writes nothing in either case.
   */
  putExpense(e: Expense, guard?: Guard): Promise<void>;
  deleteExpense(id: string, guard?: Guard): Promise<void>;
  putSweep(s: Sweep, guard?: Guard): Promise<void>;
  deleteSweep(id: string, guard?: Guard): Promise<void>;
  putCategory(c: Category): Promise<void>;
  putCategories(cs: Category[], guard?: Guard): Promise<void>;
  /** Overwrites the settings. Unguarded: the app writes settings only through `updateSettings`. */
  saveSettings(s: Settings): Promise<void>;
  /**
   * Reads the stored settings and writes `change(stored)` in one readwrite transaction, so two
   * updates in flight at once both land, and resolves with what it wrote. A `change` that throws
   * writes nothing and rejects with its error.
   */
  updateSettings(change: (stored: Settings) => Settings, guard?: Guard): Promise<Settings>;
  /**
   * Replaces everything in one transaction and stamps a fresh generation, which it resolves with.
   * Given a guard, it first refuses (`StaleWrite`, writing nothing) a store whose generation differs:
   * first-run setup passes `{ generation: null }`, so it writes only into a store never set up. A
   * restore passes none: it replaces whatever is there.
   */
  replaceAll(data: AppData, guard?: Guard): Promise<string>;
  close(): void;
}

const STORES = ['expenses', 'sweeps', 'categories', 'settings'] as const;

// Queues writes on a transaction and waits for it to commit. A put that throws
// synchronously does not abort the transaction by itself, so abort explicitly,
// or earlier writes (including a clear) would commit. Each request promise gets
// a no-op catch so none is left unhandled when the abort rejects it; the outcome
// comes from tx.done, and the caller gets the original error.
async function runInTx(
  tx: { done: Promise<void>; abort(): void },
  queue: (track: (p: Promise<unknown>) => void) => void,
): Promise<void> {
  try {
    queue((p) => { p.catch(() => undefined); });
    await tx.done;
  } catch (err) {
    try { tx.abort(); } catch { /* already finished or aborted */ }
    await tx.done.catch(() => undefined);
    throw err;
  }
}

const readSettings = (value: Settings | string | undefined): Settings => (value && typeof value === 'object' ? value : DEFAULT_SETTINGS);
const readGeneration = (value: Settings | string | undefined): string | null => (typeof value === 'string' ? value : null);

/**
 * Runs `work` in a readwrite transaction over `stores` (settings always among them, for the
 * generation). Given a guard, it first refuses a stale generation. Every request is awaited in turn,
 * so none is left behind; on any failure the transaction is aborted, nothing it wrote lands, and the
 * caller gets the original error.
 */
async function guarded<T>(tx: WriteTx, guard: Guard | undefined, work: () => Promise<T>): Promise<T> {
  try {
    if (guard) {
      const stored = readGeneration(await tx.objectStore('settings').get(GENERATION_KEY));
      if (stored !== guard.generation) throw new StaleWrite();
    }
    const result = await work();
    await tx.done;
    return result;
  } catch (err) {
    try { tx.abort(); } catch { /* already finished or aborted */ }
    await tx.done.catch(() => undefined);
    throw err;
  }
}

export async function openStore(name = 'budget-app'): Promise<Store> {
  const db = await openDB<BudgetDB>(name, 1, {
    upgrade(d) {
      d.createObjectStore('expenses', { keyPath: 'id' });
      d.createObjectStore('sweeps', { keyPath: 'id' });
      d.createObjectStore('categories', { keyPath: 'id' });
      d.createObjectStore('settings'); // 'settings' and 'generation', each under its own key
    },
  });
  const writeTx = (stores: StoreName[]): WriteTx => db.transaction([...stores, 'settings'], 'readwrite') as WriteTx;

  const load = async () => {
    const tx = db.transaction(STORES, 'readonly');
    const [expenses, sweeps, categories, settings, generation] = await Promise.all([
      tx.objectStore('expenses').getAll(), tx.objectStore('sweeps').getAll(),
      tx.objectStore('categories').getAll(), tx.objectStore('settings').get(SETTINGS_KEY),
      tx.objectStore('settings').get(GENERATION_KEY),
    ]);
    await tx.done;
    return { data: { expenses, sweeps, categories, settings: readSettings(settings) }, generation: readGeneration(generation) };
  };

  return {
    async loadAll() { return (await load()).data; },
    load,
    async putExpense(e, guard) {
      if (!guard) { await db.put('expenses', e); return; }
      const tx = writeTx(['expenses', 'categories']);
      await guarded(tx, guard, async () => {
        // Kept beside the generation check: today a category leaves the store only through a
        // restore, which the generation already catches, but this also holds if a later version
        // deletes categories some other way.
        if (!(await tx.objectStore('categories').get(e.categoryId))) throw new MissingCategory(e.categoryId);
        await tx.objectStore('expenses').put(e);
      });
    },
    async deleteExpense(id, guard) {
      if (!guard) { await db.delete('expenses', id); return; }
      const tx = writeTx(['expenses']);
      await guarded(tx, guard, async () => { await tx.objectStore('expenses').delete(id); });
    },
    async putSweep(s, guard) {
      if (!guard) { await db.put('sweeps', s); return; }
      const tx = writeTx(['sweeps']);
      await guarded(tx, guard, async () => { await tx.objectStore('sweeps').put(s); });
    },
    async deleteSweep(id, guard) {
      if (!guard) { await db.delete('sweeps', id); return; }
      const tx = writeTx(['sweeps']);
      await guarded(tx, guard, async () => { await tx.objectStore('sweeps').delete(id); });
    },
    async putCategory(c) { await db.put('categories', c); },
    async putCategories(cs, guard) {
      if (!guard) {
        const tx = db.transaction('categories', 'readwrite');
        await runInTx(tx, (track) => { for (const c of cs) track(tx.store.put(c)); });
        return;
      }
      const tx = writeTx(['categories']);
      await guarded(tx, guard, async () => {
        // All at once, not one after another; each gets a no-op catch as it is made, so a put that
        // throws part way leaves none of the earlier ones unhandled when the abort rejects them.
        const puts: Promise<unknown>[] = [];
        for (const c of cs) {
          const put = tx.objectStore('categories').put(c);
          put.catch(() => undefined);
          puts.push(put);
        }
        await Promise.all(puts);
      });
    },
    async saveSettings(s) { await db.put('settings', s, SETTINGS_KEY); },
    async updateSettings(change, guard) {
      const tx = writeTx([]);
      return guarded(tx, guard, async () => {
        const next = change(readSettings(await tx.objectStore('settings').get(SETTINGS_KEY)));
        await tx.objectStore('settings').put(next, SETTINGS_KEY);
        return next;
      });
    },
    async replaceAll(data, guard) {
      const generation = crypto.randomUUID();
      const tx = db.transaction(STORES, 'readwrite');
      const queue = (track: (p: Promise<unknown>) => void) => {
        for (const s of STORES) track(tx.objectStore(s).clear());
        for (const e of data.expenses) track(tx.objectStore('expenses').put(e));
        for (const sw of data.sweeps) track(tx.objectStore('sweeps').put(sw));
        for (const c of data.categories) track(tx.objectStore('categories').put(c));
        track(tx.objectStore('settings').put(data.settings, SETTINGS_KEY));
        track(tx.objectStore('settings').put(generation, GENERATION_KEY));
      };
      if (!guard) {
        await runInTx(tx, queue);
        return generation;
      }
      // The check and the writes share the one transaction, so nothing can land between them.
      await guarded(tx as WriteTx, guard, async () => {
        const writes: Promise<unknown>[] = [];
        queue((p) => {
          p.catch(() => undefined);
          writes.push(p);
        });
        await Promise.all(writes);
      });
      return generation;
    },
    close() { db.close(); },
  };
}
