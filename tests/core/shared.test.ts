import { expect, it } from 'vitest';
import { buildBackup, parseBackup } from '../../src/core/backup';
import { balanceOf, checkEntry, splitFrom, splitShares, type SharedBook, type SharedEntry } from '../../src/core/shared';

const expense = (over: object = {}): SharedEntry => ({
  kind: 'expense', id: 'e1', totalCents: 8000, aCents: 4000, bCents: 4000, paidBy: 'a', category: 'Dining out',
  date: '2027-03-17', note: 'Dinner', createdAt: 1, addedBy: 'a', deleted: false, ...over,
}) as SharedEntry;
const payoff = (over: object = {}): SharedEntry => ({ kind: 'payoff', id: 'p1', amountCents: 4000, from: 'b', date: '2027-03-18', note: '', createdAt: 2, addedBy: 'a', deleted: false, ...over }) as SharedEntry;
const book = (me: 'a' | 'b', ...entries: SharedEntry[]): SharedBook => ({ me, items: entries.map((entry) => ({ entry, seq: 0, rev: null })) });

it('half and half gives the payer the odd cent, whoever paid and whoever typed', () => {
  for (const who of ['a', 'b'] as const) {
    expect(splitShares(1001, { who, unit: 'percent', hundredths: 5000 }, 'a')).toEqual({ aCents: 501, bCents: 500 });
    expect(splitShares(1001, { who, unit: 'percent', hundredths: 5000 }, 'b')).toEqual({ aCents: 500, bCents: 501 });
  }
});

it('every percent of every small total adds up, and stays inside the total', () => {
  for (let total = 0; total <= 303; total += 7) for (let h = 0; h <= 10000; h += 125) for (const paidBy of ['a', 'b'] as const) {
    const s = splitShares(total, { who: 'a', unit: 'percent', hundredths: h }, paidBy)!;
    expect(s.aCents + s.bCents).toBe(total);
    expect(Math.min(s.aCents, s.bCents)).toBeGreaterThanOrEqual(0);
  }
});

it('a dollar share is exact, and one larger than the total does not fit', () => {
  expect(splitShares(8000, { who: 'b', unit: 'cents', cents: 2500 }, 'a')).toEqual({ aCents: 5500, bCents: 2500 });
  expect(splitShares(8000, { who: 'b', unit: 'cents', cents: 8001 }, 'a')).toBeNull();
  expect(splitShares(8000, { who: 'b', unit: 'percent', hundredths: 10001 }, 'a')).toBeNull();
});

it('an entry opens with the split it was made with', () => {
  const made = (split: Parameters<typeof splitShares>[1], total = 12345) => splitFrom({ totalCents: total, paidBy: 'a', ...splitShares(total, split, 'a')! }, split.who);
  for (const p of [0, 1, 33, 50, 60, 99, 100]) expect(made({ who: 'b', unit: 'percent', hundredths: p * 100 })).toEqual({ who: 'b', unit: 'percent', hundredths: p * 100 });
  expect(made({ who: 'b', unit: 'cents', cents: 1200 })).toEqual({ who: 'b', unit: 'cents', cents: 1200 });
  expect(made({ who: 'b', unit: 'percent', hundredths: 5000 }, 1)).toEqual({ who: 'b', unit: 'percent', hundredths: 5000 });
});

it('the two phones see opposite balances, and a payoff clears them', () => {
  const entries = [expense(), expense({ id: 'e2', paidBy: 'b', totalCents: 1000, aCents: 1000, bCents: 0 }), expense({ id: 'gone', deleted: true })];
  expect(balanceOf(book('a', ...entries))).toBe(3000);
  expect(balanceOf(book('b', ...entries))).toBe(-3000);
  expect(balanceOf(book('a', ...entries, payoff({ amountCents: 3000 })))).toBe(0);
  expect(balanceOf(book('b', ...entries, payoff({ amountCents: 1000 })))).toBe(-2000);
  expect(balanceOf(book('a', payoff({ from: 'a', amountCents: 500 })))).toBe(500);
});

it('an entry that does not add up, or holds a wrong field, is refused; unknown fields are dropped', () => {
  expect(checkEntry({ ...expense(), extra: 1 })).toEqual(expense());
  for (const bad of [{ aCents: 4001 }, { paidBy: 'c' }, { date: '2027-02-30' }, { category: ' ' }, { id: 'a b' }, { id: 'names' }, { totalCents: -1 }, { deleted: 0 }, { kind: 'x' }, { note: 'n'.repeat(1001) }]) {
    expect(checkEntry(expense(bad)), JSON.stringify(bad)).toBeNull();
  }
  expect(checkEntry(payoff({ amountCents: 1.5 }))).toBeNull();
  expect(checkEntry(null)).toBeNull();
});

const data = { expenses: [], sweeps: [], categories: [], settings: { bucketChanges: [{ month: '2027-03', amountCents: 1 }], lastBackupAt: null, setupDone: true } };
it('a backup carries the entries and none of what this phone has synced; one without them still opens', () => {
  const file = buildBackup({ ...data, shared: { me: 'b', items: [{ entry: expense(), seq: 9, rev: 'r', notice: 'added' }] } }, '2027-03-17T12:00:00Z');
  expect(file.shared).toEqual({ me: 'b', entries: [expense()] });
  const read = parseBackup(JSON.stringify(file));
  expect(read.ok && read.backup.shared).toEqual(file.shared);
  const old = parseBackup(JSON.stringify(buildBackup(data, '2027-03-17T12:00:00Z')));
  expect(old.ok && 'shared' in old.backup).toBe(false);
  expect(parseBackup(JSON.stringify({ ...file, shared: { me: 'b', entries: [expense({ aCents: 1 })] } }))).toEqual({ ok: false, error: 'This backup is damaged: the shared expenses are invalid.' });
});
