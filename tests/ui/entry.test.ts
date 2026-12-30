import { describe, expect, it } from 'vitest';
import { tileSpans } from '../../src/ui/components/CategoryTiles';
import { deletedMessage, monthDay, savedMessage, sweepSavedMessage, sweepUpdatedMessage, updatedMessage } from '../../src/ui/format';
import { readQuery, routeWithQuery } from '../../src/ui/router';

describe('tileSpans', () => {
  const rows = (spans: number[]) => {
    const out: number[][] = [];
    let row: number[] = [];
    for (const s of spans) {
      row.push(s);
      if (row.reduce((t, x) => t + x, 0) === 12) { out.push(row); row = []; }
    }
    expect(row).toEqual([]); // every row fills the 12 columns
    return out.map((r) => r.length);
  };

  it('puts seven tiles in a row of four and a row of three, as in the mockup', () => {
    expect(tileSpans(7)).toEqual([3, 3, 3, 3, 4, 4, 4]);
  });

  it('balances rows so the fuller ones come first', () => {
    expect(rows(tileSpans(1))).toEqual([1]);
    expect(rows(tileSpans(2))).toEqual([2]);
    expect(rows(tileSpans(5))).toEqual([3, 2]);
    expect(rows(tileSpans(9))).toEqual([3, 3, 3]);
    expect(rows(tileSpans(10))).toEqual([4, 3, 3]);
    expect(rows(tileSpans(12))).toEqual([4, 4, 4]);
    expect(rows(tileSpans(13))).toEqual([4, 3, 3, 3]);
    expect(tileSpans(0)).toEqual([]);
  });
});

describe('savedMessage', () => {
  it('names no date for today', () => {
    expect(savedMessage(1250, 'Dining out', '2027-03-17', '2027-03-17')).toBe('Added $12.50 to Dining out');
  });

  it('says for yesterday, and the month and day for any other date', () => {
    expect(savedMessage(1250, 'Dining out', '2027-03-16', '2027-03-17')).toBe('Added $12.50 to Dining out for yesterday');
    expect(savedMessage(1250, 'Dining out', '2027-04-10', '2027-03-17')).toBe('Added $12.50 to Dining out for Apr 10');
    expect(savedMessage(500, 'Fun', '2026-12-31', '2027-01-01')).toBe('Added $5.00 to Fun for yesterday');
    expect(savedMessage(500, 'Fun', '2025-01-01', '2027-01-01')).toBe('Added $5.00 to Fun for Jan 1, 2025');
  });

  it('names the year when it differs from today\'s', () => {
    expect(savedMessage(1250, 'Dining out', '2028-03-12', '2027-03-17')).toBe('Added $12.50 to Dining out for Mar 12, 2028');
    expect(savedMessage(1250, 'Dining out', '2027-12-31', '2027-03-17')).toBe('Added $12.50 to Dining out for Dec 31');
  });
});

describe('updatedMessage and deletedMessage', () => {
  it('names the new amount and category, and the date the way a save does', () => {
    expect(updatedMessage(2500, 'Groceries', '2027-03-17', '2027-03-17')).toBe('Updated $25.00 in Groceries');
    expect(updatedMessage(2500, 'Groceries', '2027-03-16', '2027-03-17')).toBe('Updated $25.00 in Groceries for yesterday');
    expect(updatedMessage(2500, 'Groceries', '2027-02-10', '2027-03-17')).toBe('Updated $25.00 in Groceries for Feb 10');
    expect(updatedMessage(2500, 'Groceries', '2028-03-12', '2027-03-17')).toBe('Updated $25.00 in Groceries for Mar 12, 2028');
    expect(sweepUpdatedMessage(40000, '2026-11-30', '2027-03-17')).toBe('Updated a $400.00 sweep for Nov 30, 2026');
    expect(sweepSavedMessage(40000, '2026-12-31', '2027-01-01')).toBe('Saved $400.00 to savings for yesterday');
  });

  it('names the deleted amount and its category, with no date', () => {
    expect(deletedMessage(4000, 'Groceries')).toBe('Deleted $40.00 from Groceries');
  });
});

describe('monthDay', () => {
  it('reads the month and day from the string, with no time zone in the way', () => {
    expect(monthDay('2027-04-10')).toBe('Apr 10');
    expect(monthDay('2027-01-01')).toBe('Jan 1');
    expect(monthDay('2027-12-31')).toBe('Dec 31');
  });

  it('adds the year when given a today in another year', () => {
    expect(monthDay('2028-03-12', '2027-03-17')).toBe('Mar 12, 2028');
    expect(monthDay('2027-03-12', '2027-03-17')).toBe('Mar 12');
  });
});

describe('readQuery', () => {
  it('reads the query after the route', () => {
    expect(readQuery('#/history?sheet=add').get('sheet')).toBe('add');
    expect(readQuery('#/?sheet=add').get('sheet')).toBe('add');
    expect(readQuery('#/history').get('sheet')).toBeNull();
    expect(readQuery('').get('sheet')).toBeNull();
  });

  it('round-trips with routeWithQuery', () => {
    expect(routeWithQuery('home', { sheet: 'add' })).toBe('#/?sheet=add');
    expect(routeWithQuery('history', { sheet: 'edit', id: 'a b' })).toBe('#/history?sheet=edit&id=a+b');
    expect(readQuery(routeWithQuery('history', { sheet: 'edit', id: 'a b' })).get('id')).toBe('a b');
  });
});
