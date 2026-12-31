import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { openStore } from '../../src/store/store';
import { DEFAULT_SETTINGS, type AppData } from '../../src/core/types';

let seq = 0;
const fresh = () => `test-db-${seq++}`;
const sample: AppData = {
  categories: [{ id: 'c1', name: 'Groceries', colorIndex: 0, order: 0, archived: false }],
  expenses: [{ id: 'e1', amountCents: 1250, categoryId: 'c1', date: '2027-03-17', note: '', createdAt: 1 }],
  sweeps: [{ id: 's1', amountCents: 40000, date: '2027-03-05', note: '', createdAt: 2 }],
  settings: { bucketChanges: [{ month: '2027-03', amountCents: 180000 }], lastBackupAt: '2027-03-05', setupDone: true },
};

it('an empty database loads as empty data with default settings', async () => {
  const store = await openStore(fresh());
  expect(await store.loadAll()).toEqual({ expenses: [], sweeps: [], categories: [], settings: DEFAULT_SETTINGS });
});

it('data survives closing and reopening', async () => {
  const name = fresh();
  const first = await openStore(name);
  await first.putCategory(sample.categories[0]!);
  await first.putExpense(sample.expenses[0]!);
  await first.putSweep(sample.sweeps[0]!);
  await first.saveSettings(sample.settings);
  first.close();
  const second = await openStore(name);
  expect(await second.loadAll()).toEqual(sample);
});

it('put replaces a record with the same id', async () => {
  const store = await openStore(fresh());
  await store.putExpense(sample.expenses[0]!);
  await store.putExpense({ ...sample.expenses[0]!, amountCents: 999 });
  expect((await store.loadAll()).expenses).toEqual([{ ...sample.expenses[0]!, amountCents: 999 }]);
});

it('delete removes a record', async () => {
  const store = await openStore(fresh());
  await store.putExpense(sample.expenses[0]!);
  await store.putSweep(sample.sweeps[0]!);
  await store.deleteExpense('e1');
  await store.deleteSweep('s1');
  const all = await store.loadAll();
  expect(all.expenses).toEqual([]);
  expect(all.sweeps).toEqual([]);
});

it('putCategories writes every category', async () => {
  const store = await openStore(fresh());
  await store.putCategories([sample.categories[0]!, { id: 'c2', name: 'Fun', colorIndex: 1, order: 1, archived: false }]);
  expect((await store.loadAll()).categories).toHaveLength(2);
});

it('replaceAll removes old data and writes the new data', async () => {
  const store = await openStore(fresh());
  await store.putExpense({ ...sample.expenses[0]!, id: 'old' });
  await store.replaceAll(sample);
  expect(await store.loadAll()).toEqual(sample);
});

it('replaceAll is all-or-nothing: a failed write leaves the old data intact', async () => {
  const store = await openStore(fresh());
  await store.putCategory(sample.categories[0]!);
  await store.putExpense(sample.expenses[0]!);
  await store.putSweep(sample.sweeps[0]!);
  await store.saveSettings(sample.settings);
  const before = await store.loadAll();
  const bad = {
    ...sample,
    categories: [{ id: 'new', name: 'New', colorIndex: 2, order: 0, archived: false }],
    expenses: [{ amountCents: 5 }] as unknown as AppData['expenses'], // no id: put throws mid-transaction
    settings: DEFAULT_SETTINGS,
  };
  await expect(store.replaceAll(bad)).rejects.toThrow();
  expect(await store.loadAll()).toEqual(before);
});

it('replaceAll keeps old data and leaks no rejection when a later record is bad', async () => {
  const store = await openStore(fresh());
  await store.putCategory(sample.categories[0]!);
  await store.putExpense(sample.expenses[0]!);
  const before = await store.loadAll();
  const bad = {
    ...sample,
    expenses: [{ ...sample.expenses[0]!, id: 'x1' }, { ...sample.expenses[0]!, id: 'x2' }],
    categories: [{ name: 'No id', colorIndex: 0, order: 0, archived: false }] as unknown as AppData['categories'],
  };
  await expect(store.replaceAll(bad)).rejects.toThrow();
  await new Promise((r) => setTimeout(r, 20)); // let any orphaned rejection surface
  expect(await store.loadAll()).toEqual(before);
});

it('putCategories writes nothing when one record is bad', async () => {
  const store = await openStore(fresh());
  const bad = { name: 'No id', colorIndex: 0, order: 0, archived: false } as unknown as AppData['categories'][number];
  await expect(store.putCategories([sample.categories[0]!, bad])).rejects.toThrow();
  await new Promise((r) => setTimeout(r, 20));
  expect((await store.loadAll()).categories).toEqual([]);
});

// Guarded writes and atomic settings, for two open copies of the app on one store.

import { MissingCategory, StaleWrite } from '../../src/store/store';

/** A store holding `sample` through a replaceAll, and the generation that replaceAll stamped. */
async function stamped() {
  const store = await openStore(fresh());
  const generation = await store.replaceAll(sample);
  return { store, generation };
}

it('replaceAll stamps a fresh generation, which load reads and loadAll leaves out', async () => {
  const store = await openStore(fresh());
  expect((await store.load()).generation).toBeNull();
  const first = await store.replaceAll(sample);
  const second = await store.replaceAll(sample);
  expect(typeof first).toBe('string');
  expect(second).not.toBe(first);
  const loaded = await store.load();
  expect(loaded).toEqual({ data: sample, generation: second, link: null });
  expect(await store.loadAll()).toEqual(sample);
  expect(Object.keys(loaded.data.settings).sort()).toEqual(['bucketChanges', 'lastBackupAt', 'setupDone']);
});

it('a failed replaceAll keeps the old generation', async () => {
  const { store, generation } = await stamped();
  const bad = { ...sample, expenses: [{ amountCents: 5 }] as unknown as AppData['expenses'] };
  await expect(store.replaceAll(bad)).rejects.toThrow();
  expect((await store.load()).generation).toBe(generation);
});

it('updateSettings writes a function of the stored settings and returns what it wrote', async () => {
  const { store, generation } = await stamped();
  const written = await store.updateSettings((s) => ({ ...s, lastBackupAt: '2027-03-17' }), { generation });
  expect(written).toEqual({ ...sample.settings, lastBackupAt: '2027-03-17' });
  expect((await store.loadAll()).settings).toEqual(written);
});

it('two settings updates in flight at once both land', async () => {
  const { store, generation } = await stamped();
  await Promise.all([
    store.updateSettings((s) => ({ ...s, lastBackupAt: '2027-03-17' }), { generation }),
    store.updateSettings((s) => ({ ...s, bucketChanges: [...s.bucketChanges, { month: '2027-04', amountCents: 90000 }] }), { generation }),
  ]);
  expect((await store.loadAll()).settings).toEqual({
    ...sample.settings, lastBackupAt: '2027-03-17', bucketChanges: [...sample.settings.bucketChanges, { month: '2027-04', amountCents: 90000 }],
  });
});

it('updateSettings writes nothing when its function throws', async () => {
  const { store, generation } = await stamped();
  await expect(store.updateSettings(() => { throw new Error('changed since'); }, { generation })).rejects.toThrow('changed since');
  await new Promise((r) => setTimeout(r, 20));
  expect((await store.loadAll()).settings).toEqual(sample.settings);
});

it('every guarded write with the stored generation lands', async () => {
  const { store, generation } = await stamped();
  const guard = { generation };
  await store.putCategories([{ id: 'c2', name: 'Fun', colorIndex: 1, order: 1, archived: false }], guard);
  await store.putExpense({ ...sample.expenses[0]!, id: 'e2', categoryId: 'c2' }, guard);
  await store.putSweep({ ...sample.sweeps[0]!, id: 's2' }, guard);
  await store.deleteExpense('e1', guard);
  await store.deleteSweep('s1', guard);
  const all = await store.loadAll();
  expect(all.expenses.map((e) => e.id)).toEqual(['e2']);
  expect(all.sweeps.map((s) => s.id)).toEqual(['s2']);
  expect(all.categories.map((c) => c.id)).toEqual(['c1', 'c2']);
});

it('every guarded write from before a replaceAll is refused as stale and writes nothing', async () => {
  const { store, generation: old } = await stamped();
  const replaced = { ...sample, expenses: [], sweeps: [] };
  await store.replaceAll(replaced);
  const guard = { generation: old };
  const attempts: [string, () => Promise<unknown>][] = [
    ['putExpense', () => store.putExpense({ ...sample.expenses[0]!, id: 'e9' }, guard)],
    ['deleteExpense', () => store.deleteExpense('e1', guard)],
    ['putSweep', () => store.putSweep({ ...sample.sweeps[0]!, id: 's9' }, guard)],
    ['deleteSweep', () => store.deleteSweep('s1', guard)],
    ['putCategories', () => store.putCategories([{ id: 'c9', name: 'Nine', colorIndex: 1, order: 1, archived: false }], guard)],
    ['updateSettings', () => store.updateSettings((s) => ({ ...s, lastBackupAt: '2027-03-17' }), guard)],
  ];
  for (const [name, attempt] of attempts) {
    await expect(attempt(), name).rejects.toBeInstanceOf(StaleWrite);
  }
  await new Promise((r) => setTimeout(r, 20)); // let any orphaned rejection surface
  expect(await store.loadAll()).toEqual(replaced);
});

it('a guarded expense in a category the store does not hold is refused and writes nothing', async () => {
  const { store, generation } = await stamped();
  const error = await store.putExpense({ ...sample.expenses[0]!, id: 'e2', categoryId: 'gone' }, { generation }).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(MissingCategory);
  expect((error as MissingCategory).categoryId).toBe('gone');
  await new Promise((r) => setTimeout(r, 20));
  expect((await store.loadAll()).expenses).toEqual(sample.expenses);
});

it('the generation check comes before the category check', async () => {
  const { store, generation: old } = await stamped();
  await store.replaceAll(sample);
  await expect(store.putExpense({ ...sample.expenses[0]!, id: 'e2', categoryId: 'gone' }, { generation: old })).rejects.toBeInstanceOf(StaleWrite);
});

it('a guarded putCategories writes nothing and leaks no rejection when one record is bad', async () => {
  const { store, generation } = await stamped();
  const bad = { name: 'No id', colorIndex: 0, order: 0, archived: false } as unknown as AppData['categories'][number];
  await expect(store.putCategories([{ id: 'c2', name: 'Fun', colorIndex: 1, order: 1, archived: false }, bad], { generation })).rejects.toThrow();
  await new Promise((r) => setTimeout(r, 20));
  expect((await store.loadAll()).categories).toEqual(sample.categories);
});

it('a replaceAll guarded with no generation lands on a database never set up', async () => {
  const store = await openStore(fresh());
  const generation = await store.replaceAll(sample, { generation: null });
  expect(await store.load()).toEqual({ data: sample, generation, link: null });
});

it('a replaceAll guarded with no generation is refused once the database is set up, and writes nothing', async () => {
  const { store, generation } = await stamped();
  const other = { ...sample, categories: [{ id: 'c9', name: 'Other', colorIndex: 1, order: 0, archived: false }], expenses: [] };
  await expect(store.replaceAll(other, { generation: null })).rejects.toBeInstanceOf(StaleWrite);
  await new Promise((r) => setTimeout(r, 20)); // let any orphaned rejection surface
  expect(await store.load()).toEqual({ data: sample, generation, link: null });
});
