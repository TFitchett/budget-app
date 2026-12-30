import { describe, expect, it } from 'vitest';
import { donutSlices, legendRows, sharePercents } from '../../src/core/shares';
import type { Category, Expense } from '../../src/core/types';

const cat = (id: string, order: number, archived = false): Category => ({ id, name: id.toUpperCase(), colorIndex: order % 8, order, archived });
const exp = (categoryId: string, amountCents: number, date = '2027-03-10'): Expense =>
  ({ id: categoryId + amountCents + date, amountCents, categoryId, date, note: '', createdAt: 0 });

describe('sharePercents', () => {
  it('rounds by largest remainder to exactly 100', () =>
    expect(sharePercents([41218, 26850, 18600, 14132, 9740, 5200, 3000])).toEqual([35, 23, 16, 12, 8, 4, 2]));
  it('gives ties to the earlier entry', () => expect(sharePercents([1, 1, 1])).toEqual([34, 33, 33]));
  it('one amount is 100', () => expect(sharePercents([500])).toEqual([100]));
  it('all zeros stay zero', () => expect(sharePercents([0, 0])).toEqual([0, 0]));
  it('empty stays empty', () => expect(sharePercents([])).toEqual([]));
});

describe('legendRows', () => {
  const categories = [cat('a', 0), cat('b', 1), cat('c', 2), cat('old', 3, true)];
  const expenses = [exp('b', 3000), exp('a', 1000), exp('b', 2000), exp('old', 1000), exp('a', 9999, '2027-02-10')];
  const rows = legendRows(expenses, categories, '2027-03');
  it('sorts by amount, largest first, and breaks ties by category order', () => expect(rows.map((r) => r.categoryId)).toEqual(['b', 'a', 'old']));
  it('sums per category within the month', () => expect(rows.map((r) => r.cents)).toEqual([5000, 1000, 1000]));
  it('leaves out categories with no spending', () => expect(rows.find((r) => r.categoryId === 'c')).toBeUndefined());
  it('keeps an archived category that has spending', () => expect(rows.find((r) => r.categoryId === 'old')?.name).toBe('OLD'));
  it('percents sum to 100', () => expect(rows.reduce((t, r) => t + r.percent, 0)).toBe(100));
});

describe('donutSlices', () => {
  const many = Array.from({ length: 9 }, (_, i) => cat(`k${i}`, i));
  const rows = legendRows(many.map((c, i) => exp(c.id, (9 - i) * 1000)), many, '2027-03');
  it('passes up to seven rows through', () => expect(donutSlices(rows.slice(0, 7))).toHaveLength(7));
  it('folds everything past the sixth row into one slice', () => {
    const slices = donutSlices(rows);
    expect(slices).toHaveLength(7);
    expect(slices[6]).toMatchObject({ key: 'else', label: 'Everything else', colorIndex: null, cents: 3000 + 2000 + 1000 });
    expect(slices.reduce((t, s) => t + s.percent, 0)).toBe(100);
  });
});
