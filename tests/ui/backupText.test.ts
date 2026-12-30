import { describe, expect, it } from 'vitest';
import type { Category } from '../../src/core/types';
import {
  alsoInBackup, alsoInBackupLine, backupShareName, bucketLine, csvFileName, exportDate, exportRefusedLine, holdsLine, madeOnLine, rangeLine, removesLine,
} from '../../src/ui/backupText';
import { withDenseOrder } from '../../src/ui/categories';

describe('holdsLine', () => {
  it('counts each kind of record, singular and plural', () => {
    expect(holdsLine({ expenses: 1, sweeps: 0, categories: 3 })).toBe('1 expense, 0 sweeps and 3 categories');
    expect(holdsLine({ expenses: 12, sweeps: 1, categories: 1 })).toBe('12 expenses, 1 sweep and 1 category');
    expect(holdsLine({ expenses: 0, sweeps: 2, categories: 8 })).toBe('0 expenses, 2 sweeps and 8 categories');
  });
});

describe('rangeLine', () => {
  it('says there are no expenses when the backup has none', () => expect(rangeLine(null, null)).toBe('No expenses'));
  it('names the year once when both ends share it', () => expect(rangeLine('2027-03-16', '2027-03-17')).toBe('From Mar 16 to Mar 17, 2027'));
  it('names both years when the range crosses one', () => expect(rangeLine('2026-12-30', '2027-01-02')).toBe('From Dec 30, 2026 to Jan 2, 2027'));
  it('names one day when every expense is on it', () => expect(rangeLine('2027-03-17', '2027-03-17')).toBe('On Mar 17, 2027'));
});

describe('madeOnLine', () => {
  it('names the local date the backup was made', () => expect(madeOnLine('2027-03-17')).toBe('Made on Mar 17, 2027'));
});

describe('removesLine', () => {
  it('names everything the phone holds now, in one sentence', () => {
    expect(removesLine({ expenses: 13, sweeps: 2, categories: 7 })).toBe('Removes all 13 expenses, 2 sweeps and 7 categories on this phone.');
    expect(removesLine({ expenses: 4, sweeps: 0, categories: 3 })).toBe('Removes all 4 expenses and 3 categories on this phone.');
  });
  it('drops "all" when a count is one', () => {
    expect(removesLine({ expenses: 4, sweeps: 1, categories: 3 })).toBe('Removes 4 expenses, 1 sweep and 3 categories on this phone.');
    expect(removesLine({ expenses: 1, sweeps: 0, categories: 1 })).toBe('Removes 1 expense and 1 category on this phone.');
  });
  it('says so when nothing is logged', () => expect(removesLine({ expenses: 0, sweeps: 0, categories: 3 })).toBe('Nothing is logged on this phone yet.'));
});

describe('records the backup also holds', () => {
  const entry = (id: string, date: string, createdAt = 0) => ({ id, amountCents: 1, date, note: '', createdAt });
  const expense = (id: string, date: string, createdAt = 0) => ({ ...entry(id, date, createdAt), categoryId: 'c' });
  it("counts the phone's expenses and sweeps whose id the backup holds, together", () => {
    const backup = { expenses: [expense('e1', '2027-03-10')], sweeps: [entry('s1', '2027-03-01')] };
    const phone = { expenses: [expense('e1', '2027-03-10'), expense('e2', '2027-03-15')], sweeps: [entry('s1', '2027-03-01'), entry('s2', '2027-03-17')] };
    expect(alsoInBackup(phone, backup)).toBe(2);
    expect(alsoInBackup(backup, backup)).toBe(2);
  });
  it('does not count an expense logged later on the day the backup was made', () => {
    const morning = { expenses: [expense('e1', '2027-03-17', 1)], sweeps: [] };
    const noon = { expenses: [expense('e1', '2027-03-17', 1), expense('e2', '2027-03-17', 2)], sweeps: [] };
    expect(alsoInBackup(noon, morning)).toBe(1);
  });
  it("matches by kind and id, so an expense id among the backup's sweeps does not count", () => {
    expect(alsoInBackup({ expenses: [expense('x', '2027-03-17')], sweeps: [] }, { expenses: [], sweeps: [entry('x', '2027-03-17')] })).toBe(0);
  });
  it('says how many of the removed records the backup holds too', () => {
    expect(alsoInBackupLine(4, 15)).toBe('4 of them are also in the backup.');
    expect(alsoInBackupLine(1, 15)).toBe('1 of them is also in the backup.');
    expect(alsoInBackupLine(15, 15)).toBe('All of them are also in the backup.');
  });
  it('says nothing when none are, or nothing is logged', () => {
    expect(alsoInBackupLine(0, 15)).toBeNull();
    expect(alsoInBackupLine(0, 0)).toBeNull();
  });
});

describe('bucketLine', () => {
  it('names both buckets when they differ', () => expect(bucketLine(180000, 150000)).toBe('Monthly bucket: $1,800.00 becomes $1,500.00.'));
  it('says nothing when they match', () => expect(bucketLine(180000, 180000)).toBeNull());
});

describe('exportRefusedLine', () => {
  it('points to History for an expense in a category the phone lacks', () => {
    expect(exportRefusedLine('This backup is damaged: expense 1 has an unknown category.')).toBe('An expense in History shows no category. Give it a category, then export again.');
    expect(exportRefusedLine('This backup is damaged: expense 12 has an unknown category.')).toBe('An expense in History shows no category. Give it a category, then export again.');
  });
  it('gives any other reason without the opening the gate adds', () =>
    expect(exportRefusedLine('This backup is damaged: sweep 2 has an invalid amount.')).toBe("This phone's data has a problem, so no backup was made: sweep 2 has an invalid amount."));
  it('keeps any other refusal whole', () =>
    expect(exportRefusedLine('This file is not a budget backup.')).toBe("This phone's data has a problem, so no backup was made: This file is not a budget backup."));
});

describe('backupShareName', () => {
  it('names the shared file as plain text', () => expect(backupShareName('2027-03-17')).toBe('budget-backup-2027-03-17.txt'));
});

describe('exportDate', () => {
  it('is the local calendar date of the export time', () => {
    const local = new Date(2027, 2, 10, 23, 30);
    expect(exportDate(local.toISOString())).toBe('2027-03-10');
  });
});

describe('csvFileName', () => {
  it('names the CSV by date', () => expect(csvFileName('2027-03-17')).toBe('budget-expenses-2027-03-17.csv'));
});

const cat = (id: string, order: number, archived = false, colorIndex = 0): Category => ({ id, name: id, colorIndex, order, archived });

describe('withDenseOrder', () => {
  it('numbers active categories 0, 1, 2 in their order, then archived ones after them', () => {
    const list = [cat('b', 7), cat('x', 2, true), cat('a', 3), cat('c', 40), cat('y', 0, true)];
    expect(withDenseOrder(list).map((c) => [c.id, c.order])).toEqual([['a', 0], ['b', 1], ['c', 2], ['y', 3], ['x', 4]]);
  });
  it('keeps the list order between categories that repeat an order', () => {
    const list = [cat('first', 2), cat('second', 2), cat('zero', 0)];
    expect(withDenseOrder(list).map((c) => [c.id, c.order])).toEqual([['zero', 0], ['first', 1], ['second', 2]]);
  });
  it('leaves every other field alone', () => {
    expect(withDenseOrder([cat('a', 9, false, 5)])).toEqual([{ id: 'a', name: 'a', colorIndex: 5, order: 0, archived: false }]);
  });
});

describe('a bucket turned off or on by a restore', () => {
  it('says none for the side without one', () => {
    expect(bucketLine(180000, 0)).toBe('Monthly bucket: $1,800.00 becomes none.');
    expect(bucketLine(0, 150000)).toBe('Monthly bucket: none becomes $1,500.00.');
    expect(bucketLine(0, 0)).toBeNull();
  });
});
