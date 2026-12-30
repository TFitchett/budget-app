import { describe, expect, it } from 'vitest';
import { newestFirst } from '../../src/ui/order';

const entry = (id: string, date: string, createdAt: number) => ({ id, date, createdAt });

describe('newestFirst', () => {
  it('puts the latest date first', () => {
    const list = [entry('a', '2027-03-01', 5), entry('b', '2027-03-17', 1), entry('c', '2027-03-09', 9)];
    expect(newestFirst(list).map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });

  it('breaks a tie on the date with the latest createdAt', () => {
    const list = [entry('early', '2027-03-17', 100), entry('late', '2027-03-17', 200), entry('older', '2027-03-16', 999)];
    expect(newestFirst(list).map((e) => e.id)).toEqual(['late', 'early', 'older']);
  });

  it('puts a future date ahead of today', () => {
    const list = [entry('today', '2027-03-17', 2), entry('future', '2027-03-20', 1)];
    expect(newestFirst(list).map((e) => e.id)).toEqual(['future', 'today']);
  });

  it('crosses months and years by the date string alone', () => {
    const list = [entry('dec', '2026-12-31', 1), entry('jan', '2027-01-01', 1), entry('feb', '2027-02-28', 1)];
    expect(newestFirst(list).map((e) => e.id)).toEqual(['feb', 'jan', 'dec']);
  });

  it('leaves its input in place', () => {
    const list = [entry('a', '2027-03-01', 1), entry('b', '2027-03-02', 1)];
    const copy = [...list];
    newestFirst(list);
    expect(list).toEqual(copy);
  });
});
