import { describe, expect, it } from 'vitest';
import { backupFileName, buildBackup, daysSinceBackup, parseBackup, toCsv } from '../../src/core/backup';
import type { AppData } from '../../src/core/types';

const data: AppData = {
  categories: [{ id: 'c1', name: 'Groceries', colorIndex: 0, order: 0, archived: false }, { id: 'c2', name: 'Dining out', colorIndex: 1, order: 1, archived: false }],
  expenses: [
    { id: 'e2', amountCents: 1840, categoryId: 'c2', date: '2027-03-17', note: 'lunch, with "tip"', createdAt: 2 },
    { id: 'e1', amountCents: 6412, categoryId: 'c1', date: '2027-03-16', note: '', createdAt: 1 },
  ],
  sweeps: [{ id: 's1', amountCents: 40000, date: '2027-03-05', note: '', createdAt: 3 }],
  settings: { bucketChanges: [{ month: '2027-03', amountCents: 180000 }], lastBackupAt: null, setupDone: true },
};
const NOT_A_BACKUP = 'This file is not a budget backup.';
const NEWER = 'This backup comes from a newer version of the app. Update the app, then restore.';

describe('backup', () => {
  it('round-trips every store', () => {
    const result = parseBackup(JSON.stringify(buildBackup(data, '2027-03-17T12:00:00.000Z')));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { app, schemaVersion, exportedAt, ...rest } = result.backup;
    expect(rest).toEqual(data);
    expect({ app, schemaVersion, exportedAt }).toEqual({ app: 'budget-app', schemaVersion: 1, exportedAt: '2027-03-17T12:00:00.000Z' });
    expect(result.summary).toEqual({ expenses: 2, sweeps: 1, categories: 2, firstDate: '2027-03-16', lastDate: '2027-03-17', exportedAt: '2027-03-17T12:00:00.000Z' });
  });
  it('refuses text that is not JSON', () => expect(parseBackup('hello')).toEqual({ ok: false, error: NOT_A_BACKUP }));
  it('refuses JSON without the app marker', () => expect(parseBackup('{"expenses":[]}')).toEqual({ ok: false, error: NOT_A_BACKUP }));
  it('refuses a newer schema version', () =>
    expect(parseBackup(JSON.stringify({ ...buildBackup(data, 'x'), schemaVersion: 2 }))).toEqual({ ok: false, error: NEWER }));
  it.each([
    ['a non-integer amount', (b: any) => { b.expenses[0].amountCents = 18.4; }],
    ['a negative amount', (b: any) => { b.expenses[0].amountCents = -5; }],
    ['an invalid date', (b: any) => { b.expenses[0].date = '2027-02-30'; }],
    ['an expense in an unknown category', (b: any) => { b.expenses[0].categoryId = 'zzz'; }],
    ['a missing store', (b: any) => { delete b.sweeps; }],
    ['a malformed bucket month', (b: any) => { b.settings.bucketChanges[0].month = 'March'; }],
    ['a duplicate expense id', (b: any) => { b.expenses[1].id = b.expenses[0].id; }],
  ])('refuses %s', (_name, damage) => {
    const backup = JSON.parse(JSON.stringify(buildBackup(data, 'x')));
    damage(backup);
    const result = parseBackup(JSON.stringify(backup));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/^This backup is damaged: /);
  });
  it('drops unknown keys from records', () => {
    const backup: any = JSON.parse(JSON.stringify(buildBackup(data, '2027-03-17T12:00:00.000Z')));
    backup.expenses[0].extra = 'x';
    backup.settings.other = 1;
    const result = parseBackup(JSON.stringify(backup));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.backup.expenses[0]!).sort()).toEqual(['amountCents', 'categoryId', 'createdAt', 'date', 'id', 'note']);
    expect(Object.keys(result.backup.settings).sort()).toEqual(['bucketChanges', 'lastBackupAt', 'setupDone']);
  });
  it.each([[0], ['1'], [null]])('refuses schemaVersion %j as not a backup', (v) => {
    const backup = { ...buildBackup(data, 'x'), schemaVersion: v };
    expect(parseBackup(JSON.stringify(backup))).toEqual({ ok: false, error: NOT_A_BACKUP });
  });
});

describe('csv', () => {
  const csv = toCsv(data.expenses, data.categories);
  it('has a header and CRLF line endings', () => expect(csv.split('\r\n')[0]).toBe('date,amount,category,title'));
  it('orders rows by date, then by creation', () => expect(csv.split('\r\n')[1]).toBe('2027-03-16,64.12,Groceries,'));
  it('quotes a note with a comma or a quote', () => expect(csv.split('\r\n')[2]).toBe('2027-03-17,18.40,Dining out,"lunch, with ""tip"""'));
  it('neutralizes a note a spreadsheet would read as a formula', () => {
    const risky = [{ ...data.expenses[1]!, note: '=SUM(A1)' }];
    expect(toCsv(risky, data.categories).split('\r\n')[1]).toBe("2027-03-16,64.12,Groceries,'=SUM(A1)");
  });
});

describe('helpers', () => {
  it('names the file by date', () => expect(backupFileName('2027-03-17')).toBe('budget-backup-2027-03-17.json'));
  it('counts days since the last backup', () => expect(daysSinceBackup('2027-03-05', '2027-03-17')).toBe(12));
  it('is null with no backup yet', () => expect(daysSinceBackup(null, '2027-03-17')).toBeNull());
});

describe('restore gate hardening', () => {
  const ISO = '2027-03-17T12:00:00.000Z';
  const fresh = (): any => JSON.parse(JSON.stringify(buildBackup(data, ISO)));
  const damagedWith = (b: any, message: string) => expect(parseBackup(JSON.stringify(b))).toEqual({ ok: false, error: `This backup is damaged: ${message}` });

  it('wraps a color index into the palette', () => {
    const b = fresh();
    b.categories[0].colorIndex = 1000003;
    const r = parseBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.categories[0]!.colorIndex).toBe(3);
  });
  it('never returns a negative day count', () => expect(daysSinceBackup('2027-03-20', '2027-03-17')).toBe(0));
  it('refuses a repeated bucket month', () => {
    const b = fresh();
    b.settings.bucketChanges.push({ month: '2027-03', amountCents: 1 });
    damagedWith(b, 'bucket change 2 repeats a month.');
  });
  it('refuses month 0000-01', () => {
    const b = fresh();
    b.settings.bucketChanges[0].month = '0000-01';
    damagedWith(b, 'bucket change 1 has an invalid month.');
  });
  it('refuses a blank category name but allows duplicate names', () => {
    const b = fresh();
    b.categories[1].name = 'Groceries';
    expect(parseBackup(JSON.stringify(b)).ok).toBe(true);
    b.categories[1].name = '   ';
    damagedWith(b, 'category 2 has an invalid name.');
  });
  it('refuses an unreadable exportedAt', () => {
    const b = fresh();
    b.exportedAt = 'x';
    damagedWith(b, 'the export time is missing or invalid.');
  });
  it('checks stores before exportedAt, so the intended field is reported', () => {
    const b = JSON.parse(JSON.stringify(buildBackup(data, 'x')));
    b.expenses[0].date = '2027-02-30';
    damagedWith(b, 'expense 1 has an invalid date.');
  });
  it('guards a formula behind a leading space', () => {
    const risky = [{ ...data.expenses[1]!, note: ' =1+1' }];
    expect(toCsv(risky, data.categories).split('\r\n')[1]).toBe("2027-03-16,64.12,Groceries,' =1+1");
  });
  it('accepts a leading byte-order mark', () => {
    expect(parseBackup('﻿' + JSON.stringify(buildBackup(data, ISO))).ok).toBe(true);
  });
  it('refuses an oversized note or category name', () => {
    const b = fresh();
    b.expenses[0].note = 'a'.repeat(1001);
    damagedWith(b, 'expense 1 has an invalid note.');
    const c = fresh();
    c.categories[0].name = 'a'.repeat(101);
    damagedWith(c, 'category 1 has an invalid name.');
  });
});

describe('exact refusal for each restore check', () => {
  const ISO = '2027-03-17T12:00:00.000Z';
  const D = 'This backup is damaged: ';
  it.each([
    ['a non-integer amount', (b: any) => { b.expenses[0].amountCents = 18.4; }, 'expense 1 has an invalid amount.'],
    ['a negative amount', (b: any) => { b.expenses[0].amountCents = -5; }, 'expense 1 has an invalid amount.'],
    ['an invalid date', (b: any) => { b.expenses[0].date = '2027-02-30'; }, 'expense 1 has an invalid date.'],
    ['an unknown category', (b: any) => { b.expenses[0].categoryId = 'zzz'; }, 'expense 1 has an unknown category.'],
    ['a missing store', (b: any) => { delete b.sweeps; }, 'sweep list is missing.'],
    ['a malformed bucket month', (b: any) => { b.settings.bucketChanges[0].month = 'March'; }, 'bucket change 1 has an invalid month.'],
    ['a repeated bucket month', (b: any) => { b.settings.bucketChanges.push({ month: '2027-03', amountCents: 1 }); }, 'bucket change 2 repeats a month.'],
    ['a repeated expense id', (b: any) => { b.expenses[1].id = b.expenses[0].id; }, 'expense 2 repeats an id.'],
    ['a blank category name', (b: any) => { b.categories[0].name = '  '; }, 'category 1 has an invalid name.'],
    ['a long category name', (b: any) => { b.categories[0].name = 'a'.repeat(101); }, 'category 1 has an invalid name.'],
    ['a long note', (b: any) => { b.expenses[0].note = 'a'.repeat(1001); }, 'expense 1 has an invalid note.'],
    ['setup never finished', (b: any) => { b.settings.setupDone = false; }, 'the settings say setup was never finished.'],
    ['no monthly bucket', (b: any) => { b.settings.bucketChanges = []; }, 'no monthly bucket is set.'],
    ['an invalid exportedAt', (b: any) => { b.exportedAt = 'x'; }, 'the export time is missing or invalid.'],
  ])('refuses %s with its own message', (_name, damage, message) => {
    const backup = JSON.parse(JSON.stringify(buildBackup(data, ISO)));
    damage(backup);
    expect(parseBackup(JSON.stringify(backup))).toEqual({ ok: false, error: D + message });
  });
});
