import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handle, type Env } from '../../server/worker';
import { balanceOf, liveEntries, sameEntry, type SharedBook, type Who } from '../../src/core/shared';
import type { AppData } from '../../src/core/types';
import { sharedActions, SharedGone, type NewShared, type SharedActions } from '../../src/shared/actions';
import { claimServer } from '../../src/shared/api';
import { shareId, type Link } from '../../src/shared/book';
import { pairKeys } from '../../src/shared/seal';
import { runSync } from '../../src/shared/useSync';
import { openStore, type Store } from '../../src/store/store';
import { testDatabase } from '../server/d1';

/** Two phones, each the app's real store and actions, against the server's real code. */
const CODE = 'ABCDEFGHJKMNPQRSTVWX';
let env: Env;
let offline = false;
beforeEach(() => {
  env = { DB: testDatabase(), ALLOWED_ORIGIN: '*', VAPID_SUBJECT: '' };
  offline = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (offline) throw new TypeError('offline');
    return handle(new Request(url, { method: init.method, headers: init.headers, body: init.body }), env, { waitUntil: () => undefined });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

let n = 0;
class Phone {
  data!: AppData; link!: Link | null; generation: string | null = null; store!: Store; shared!: SharedActions;
  private tail: Promise<unknown> = Promise.resolve();
  heard = 0;
  static async make(categories: string[]) {
    const p = new Phone();
    p.store = await openStore(`phone-${n++}`);
    p.generation = await p.store.replaceAll({
      expenses: [], sweeps: [], settings: { bucketChanges: [{ month: '2027-03', amountCents: 100000 }], lastBackupAt: null, setupDone: true },
      categories: categories.map((name, i) => ({ id: `${name}-${i}`, name, colorIndex: i, order: i, archived: false })),
    });
    await p.read();
    p.shared = sharedActions({
      store: p.store,
      serial: (work, o) => { const run = p.tail.then(work).then((r) => { if (!o?.news || o.news(r)) p.heard += 1; return r; }); p.tail = run.catch(() => undefined); return run; },
      current: () => p.data, adopt: (change, link) => { p.data = change(p.data); if (link !== undefined) p.link = link; },
      link: () => p.link, guard: () => ({ generation: p.generation }),
    });
    return p;
  }
  async read() { ({ data: this.data, link: this.link, generation: this.generation } = await this.store.load()); }
  get book(): SharedBook { return this.data.shared!; }
  pair(me: Who, names: { a: string; b: string } | null = null, code = CODE, joined?: { a: string; b: string }) {
    return this.shared.pair({ code, device: `d${n++}`, cursor: 0, lastSyncAt: null, notify: false, hideDetails: false }, me, names, joined);
  }
  async sync(during?: () => Promise<unknown>) {
    const link = this.link!;
    const { pulled, sent } = await runSync(link, this.data.shared ?? null);
    await during?.();
    await this.shared.takeIn(link.code, pulled, sent, link.cursor === 0);
  }
  /** The phone's own expenses, as category, cents and note; also proves memory and the store agree. */
  async mine() {
    const stored = await this.store.load();
    const byId = <T extends { id: string }>(l: T[]) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect({ ...this.data, expenses: byId(this.data.expenses), categories: byId(this.data.categories) }).toEqual({ ...stored.data, expenses: byId(stored.data.expenses), categories: byId(stored.data.categories) });
    expect(this.link).toEqual(stored.link);
    const names = new Map(this.data.categories.map((c) => [c.id, c.name]));
    return this.data.expenses.map((e) => `${names.get(e.categoryId)} ${e.amountCents} ${e.note}`).sort();
  }
}
const dinner = (over: Partial<NewShared> = {}): NewShared => ({ totalCents: 8000, aCents: 4000, bCents: 4000, paidBy: 'a', date: '2027-03-17', note: 'Dinner', ...over });

async function pairUp(second = ['Groceries', 'Dining out']) {
  const a = await Phone.make(['Dining out', 'Fun']);
  const b = await Phone.make(second);
  await claimServer((await pairKeys(CODE)).token);
  await a.pair('a', { a: 'Alex', b: 'Sam' });
  await a.sync();
  await b.pair('b');
  await b.sync();
  return { a, b };
}

it('an expense reaches the other phone, each budget holding its own share in the same-named category', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner({ aCents: 5000, bCents: 3000 }), 'Dining out-0');
  await a.sync();
  await b.sync();
  expect(await a.mine()).toEqual(['Dining out 5000 Dinner']);
  expect(await b.mine()).toEqual(['Dining out 3000 Dinner']);
  expect([balanceOf(a.book), balanceOf(b.book)]).toEqual([3000, -3000]);
  expect(a.book.items.every((i) => i.rev === null)).toBe(true);
});

it('a category the other phone lacks is added once; a share of zero adds nothing there', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner(), 'Fun-1');
  await a.shared.addShared(dinner({ note: 'Show' }), 'Fun-1');
  await a.shared.addShared(dinner({ note: 'Gift', aCents: 8000, bCents: 0 }), 'Dining out-0');
  await a.sync();
  await b.sync();
  expect(await b.mine()).toEqual(['Fun 4000 Dinner', 'Fun 4000 Show']);
  expect(b.data.categories.filter((c) => c.name === 'Fun')).toHaveLength(1);
});

it('offline work on both phones meets in the middle', async () => {
  const { a, b } = await pairUp();
  offline = true;
  await a.shared.addShared(dinner(), 'Dining out-0');
  await b.shared.addShared(dinner({ note: 'Food', paidBy: 'b' }), 'Groceries-0');
  await expect(a.sync()).rejects.toThrow();
  offline = false;
  await a.sync(); await b.sync(); await a.sync();
  expect(await a.mine()).toEqual(['Dining out 4000 Dinner', 'Groceries 4000 Food']);
  expect(await b.mine()).toEqual(['Dining out 4000 Dinner', 'Groceries 4000 Food']);
  expect(balanceOf(a.book)).toBe(0);
});

it('both edit the same one before syncing: the edit that arrives last wins on both phones', async () => {
  const { a, b } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  await a.shared.patchShared(record.id, { note: 'from a' });
  await b.shared.patchShared(record.id, { note: 'from b' });
  await b.sync(); await a.sync(); await b.sync();
  expect([await a.mine(), await b.mine()]).toEqual([['Dining out 4000 from a'], ['Dining out 4000 from a']]);
});

it('an edit made while a sync is in flight is kept and sent next', async () => {
  const { a, b } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(() => a.shared.patchShared(record.id, { note: 'Later' }));
  expect(await a.mine()).toEqual(['Dining out 4000 Later']);
  await a.sync(); await b.sync();
  expect(await b.mine()).toEqual(['Dining out 4000 Later']);
});

it('a category moved on one phone stays there, through later edits from the other', async () => {
  const { a, b } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  await b.shared.patchShared(record.id, {}, 'Groceries-0');
  await b.sync();
  await a.shared.patchShared(record.id, dinner({ totalCents: 9000, aCents: 4500, bCents: 4500 }));
  await a.sync(); await b.sync();
  expect(await a.mine()).toEqual(['Dining out 4500 Dinner']);
  expect(await b.mine()).toEqual(['Groceries 4500 Dinner']);
});

it('a delete and its Undo reach both phones, and an edit of a deleted one is refused', async () => {
  const { a, b } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Fun-1');
  await a.sync(); await b.sync();
  const { undo } = await b.shared.removeEntry(record.id);
  await b.sync(); await a.sync();
  expect([await a.mine(), await b.mine(), balanceOf(a.book)]).toEqual([[], [], 0]);
  await expect(a.shared.patchShared(record.id, { note: 'x' })).rejects.toThrow(SharedGone);
  await undo();
  await b.sync(); await a.sync();
  expect([await a.mine(), await b.mine()]).toEqual([['Fun 4000 Dinner'], ['Fun 4000 Dinner']]);
});

it('paying off clears both balances and counts in neither budget', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  await b.shared.addPayoff({ amountCents: 4000, from: 'b', date: '2027-03-18', note: '' });
  await b.sync(); await a.sync();
  expect([balanceOf(a.book), balanceOf(b.book)]).toEqual([0, 0]);
  expect(await b.mine()).toEqual(['Dining out 4000 Dinner']);
});

it('a restore of an old backup keeps the pairing, and what was shared since comes back', async () => {
  const { a, b } = await pairUp();
  const old = structuredClone(b.data);
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  await b.store.replaceAll({ ...old, shared: undefined });
  await b.read();
  expect(await b.mine()).toEqual(['Dining out 4000 Dinner']);
  expect(b.link?.cursor).toBe(0);
  await a.shared.addShared(dinner({ note: 'More' }), 'Dining out-0');
  await a.sync(); await b.sync();
  expect(await b.mine()).toEqual(['Dining out 4000 Dinner', 'Dining out 4000 More']);
});

it('a new phone with only the code gets everything back', async () => {
  const { a } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync();
  const fresh = await Phone.make(['Home']);
  await fresh.pair('a');
  await fresh.sync();
  expect(await fresh.mine()).toEqual(['Dining out 4000 Dinner']);
  expect(balanceOf(fresh.book)).toBe(4000);
});

it('a lost server is filled again from one phone', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  env = { ...env, DB: testDatabase() };
  const code = 'ZZZZZZZZZZZZZZZZZZZZ';
  await claimServer((await pairKeys(code)).token);
  await b.pair('b', { a: 'Alex', b: 'Sam' }, code);
  await b.sync();
  const fresh = await Phone.make(['Home']);
  await fresh.pair('a', null, code);
  await fresh.sync();
  expect(await fresh.mine()).toEqual(['Dining out 4000 Dinner']);
});

it('many changes go out in batches, and a sync with no news tells no other copy', async () => {
  const { a, b } = await pairUp();
  for (let i = 0; i < 95; i++) await a.shared.addShared(dinner({ note: `${i}` }), 'Dining out-0');
  await a.sync(); await b.sync();
  expect(liveEntries(b.book)).toHaveLength(95);
  const before = b.heard;
  await b.sync();
  expect(b.heard).toBe(before);
});

it('a sync that finishes after unpairing changes nothing', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync();
  await b.sync(() => b.shared.unpair());
  expect(await b.mine()).toEqual([]);
  expect(b.link).toBeNull();
});

it('a record nobody can read is skipped and does not hold up the rest', async () => {
  const { a, b } = await pairUp();
  await env.DB.prepare('INSERT INTO records (id, seq, blob) VALUES (?, 900, ?)').bind('junk', 'AAAA'.repeat(20)).run();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  expect(await b.mine()).toEqual(['Dining out 4000 Dinner']);
});

it('an unpaired phone that restores a backup gets its shared book from it', async () => {
  const { a } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  const fresh = await Phone.make(['Home']);
  await fresh.store.replaceAll(a.data);
  await fresh.read();
  expect(fresh.link).toBeNull();
  expect(fresh.data.expenses.map((e) => e.id)).toEqual([shareId(record.id)]);
  expect(liveEntries(fresh.book)).toHaveLength(1);
});

it('an answer that never arrives: the resend keeps the other phone\'s later edit, or its delete', async () => {
  const { a, b } = await pairUp();
  const { record: edited } = await a.shared.addShared(dinner(), 'Dining out-0');
  const { record: deleted } = await a.shared.addShared(dinner({ note: 'Gone' }), 'Dining out-0');
  await runSync(a.link!, a.book); // the server stored both; the phone never heard
  await b.sync();
  await b.shared.patchShared(edited.id, { totalCents: 6000, aCents: 3000, bCents: 3000 });
  await b.shared.removeEntry(deleted.id);
  await b.sync(); await a.sync(); await b.sync();
  expect([await a.mine(), await b.mine()]).toEqual([['Dining out 3000 Dinner'], ['Dining out 3000 Dinner']]);
  expect(a.book.items.every((i) => i.rev === null)).toBe(true);
});

it('moving only this phone\'s category sends nothing, so the other phone\'s edit stands; so does its Undo', async () => {
  const { a, b } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  await b.shared.patchShared(record.id, { totalCents: 6000, aCents: 3000, bCents: 3000 });
  await b.sync();
  const { undo } = await a.shared.patchShared(record.id, {}, 'Fun-1');
  expect(await a.mine()).toEqual(['Fun 4000 Dinner']);
  expect(a.book.items.every((i) => i.rev === null)).toBe(true);
  await a.sync(); await b.sync();
  expect([await a.mine(), await b.mine()]).toEqual([['Fun 3000 Dinner'], ['Dining out 3000 Dinner']]);
  await undo();
  expect(await a.mine()).toEqual(['Dining out 3000 Dinner']);
});

it('both mark the same balance paid before syncing: it is paid once; and a later balance can be paid again', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync(); await b.sync();
  const paid = { amountCents: 4000, from: 'b' as const, date: '2027-03-18', note: '' };
  await a.shared.addPayoff(paid);
  const second = await b.shared.addPayoff(paid);
  await a.sync(); await b.sync(); await a.sync();
  expect([balanceOf(a.book), balanceOf(b.book)]).toEqual([0, 0]);
  await second.undo();
  expect(balanceOf(b.book)).toBe(-4000);
  await b.shared.addPayoff(paid);
  await b.shared.addShared(dinner(), 'Dining out-1');
  await b.shared.addPayoff(paid);
  await b.sync(); await a.sync();
  expect([balanceOf(a.book), liveEntries(a.book).length]).toEqual([0, 4]);
});

it('a pair made anew with the letters crossed keeps every share, and the balance, on both phones', async () => {
  const { a } = await pairUp();
  await a.shared.addShared(dinner({ aCents: 7000, bCents: 1000 }), 'Dining out-0');
  await a.sync();
  env = { ...env, DB: testDatabase() };
  const code = 'BBBBBBBBBBBBBBBBBBBB';
  const c = await Phone.make(['Dining out']);
  await claimServer((await pairKeys(code)).token);
  await c.pair('a', { a: 'Sam', b: 'Alex' }, code);
  await c.sync();
  await a.pair('b', null, code, { a: 'Sam', b: 'Alex' });
  await a.sync(); await a.sync(); await c.sync(); // the first full sync finds what the server lacks, the next sends it
  expect([await a.mine(), balanceOf(a.book)]).toEqual([['Dining out 7000 Dinner'], 1000]);
  expect([await c.mine(), balanceOf(c.book)]).toEqual([['Dining out 1000 Dinner'], -1000]);
});

it('joining again as the right person fixes a wrong choice and moves no share', async () => {
  const { a, b } = await pairUp();
  await a.shared.addShared(dinner({ aCents: 7000, bCents: 1000 }), 'Dining out-0');
  await a.sync(); await b.sync();
  const names = { a: 'Alex', b: 'Sam' };
  await b.pair('a', null, CODE, names); await b.sync();
  expect(await b.mine()).toEqual(['Dining out 7000 Dinner']);
  await b.pair('b', null, CODE, names); await b.sync();
  expect(await b.mine()).toEqual(['Dining out 1000 Dinner']);
});

it('changes made after this phone stopped sharing go out when it joins again', async () => {
  const { a, b } = await pairUp();
  const x = (await a.shared.addShared(dinner(), 'Dining out-0')).record;
  const y = (await a.shared.addShared(dinner({ note: 'Gone' }), 'Dining out-0')).record;
  await a.sync();
  await a.shared.unpair();
  await a.shared.patchShared(x.id, { totalCents: 6000, aCents: 3000, bCents: 3000 });
  await a.shared.removeEntry(y.id);
  await a.pair('a', null, CODE, { a: 'Alex', b: 'Sam' });
  await a.sync(); await b.sync();
  expect([await a.mine(), await b.mine()]).toEqual([['Dining out 3000 Dinner'], ['Dining out 3000 Dinner']]);
});

it('a backup restored after pairing anew brings its shared entries, and the server gets them', async () => {
  const { a } = await pairUp();
  await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync();
  const backup = structuredClone(a.data);
  env = { ...env, DB: testDatabase() };
  const code = 'BBBBBBBBBBBBBBBBBBBB';
  await claimServer((await pairKeys(code)).token);
  const c = await Phone.make(['Home']);
  await c.pair('a', { a: 'Alex', b: 'Sam' }, code);
  await c.sync();
  await c.store.replaceAll(backup);
  await c.read();
  await c.sync();
  await c.sync();
  expect([await c.mine(), balanceOf(c.book)]).toEqual([['Dining out 4000 Dinner'], 4000]);
  const d = await Phone.make(['Home']);
  await d.pair('b', null, code);
  await d.sync();
  expect(balanceOf(d.book)).toBe(-4000);
});

it('a sync leaves an entry saying what it said, so its Undo still stands', async () => {
  const { a } = await pairUp();
  const { record } = await a.shared.addShared(dinner(), 'Dining out-0');
  await a.sync();
  expect(sameEntry(a.book.items.find((i) => i.entry.id === record.id)!.entry, record)).toBe(true);
});
