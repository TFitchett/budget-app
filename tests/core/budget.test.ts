import { describe, expect, it } from 'vitest';
import { bucketFor, monthSummary, setBucket, spentIn } from '../../src/core/budget';
import type { BucketChange, Expense } from '../../src/core/types';

let n = 0;
const exp = (date: string, amountCents: number, categoryId = 'c1'): Expense =>
  ({ id: `e${n++}`, amountCents, categoryId, date, note: '', createdAt: n });

describe('bucket lookup', () => {
  const changes: BucketChange[] = [{ month: '2027-01', amountCents: 180000 }, { month: '2027-04', amountCents: 200000 }];
  it('uses the latest change at or before the month', () => {
    expect(bucketFor(changes, '2027-01')).toBe(180000);
    expect(bucketFor(changes, '2027-03')).toBe(180000);
    expect(bucketFor(changes, '2027-04')).toBe(200000);
    expect(bucketFor(changes, '2028-01')).toBe(200000);
  });
  it('uses the earliest change for a month before every change', () => expect(bucketFor(changes, '2026-11')).toBe(180000));
  it('is zero with no changes', () => expect(bucketFor([], '2027-01')).toBe(0));
  it('does not depend on input order', () => expect(bucketFor([...changes].reverse(), '2027-03')).toBe(180000));
});

describe('goal edits', () => {
  const start: BucketChange[] = [{ month: '2027-01', amountCents: 180000 }];
  it('the first edit creates the first change', () =>
    expect(setBucket([], '2027-01', 180000)).toEqual([{ month: '2027-01', amountCents: 180000 }]));
  it('changes the current month and later months', () => {
    const next = setBucket(start, '2027-03', 210000);
    expect(bucketFor(next, '2027-03')).toBe(210000);
    expect(bucketFor(next, '2027-05')).toBe(210000);
  });
  it('leaves closed months alone', () => expect(bucketFor(setBucket(start, '2027-03', 210000), '2027-02')).toBe(180000));
  it('a second edit in the same month replaces the first', () => {
    const next = setBucket(setBucket(start, '2027-03', 210000), '2027-03', 150000);
    expect(next).toHaveLength(2);
    expect(bucketFor(next, '2027-03')).toBe(150000);
  });
  it('does not mutate its input', () => { setBucket(start, '2027-03', 210000); expect(start).toHaveLength(1); });
  it('an edit in the setup month leaves earlier months on the first amount', () => {
    const first = setBucket([], '2027-02', 180000); // first run in March stamps the month before, see Task 6
    const edited = setBucket(first, '2027-03', 210000);
    expect(bucketFor(edited, '2027-01')).toBe(180000);
    expect(bucketFor(edited, '2027-02')).toBe(180000);
    expect(bucketFor(edited, '2027-03')).toBe(210000);
  });
  it('changes the left figure for the current month', () => {
    const expenses = [exp('2027-03-02', 118740)];
    const before = monthSummary({ expenses, bucketChanges: start, month: '2027-03', today: '2027-03-17' });
    const after = monthSummary({ expenses, bucketChanges: setBucket(start, '2027-03', 210000), month: '2027-03', today: '2027-03-17' });
    expect(before.leftCents).toBe(61260);
    expect(after.leftCents).toBe(91260);
  });
});

describe('month summary', () => {
  const bucketChanges: BucketChange[] = [{ month: '2027-03', amountCents: 180000 }];
  it('sums only the expenses dated in the month', () =>
    expect(spentIn([exp('2027-02-28', 100), exp('2027-03-01', 200), exp('2027-03-31', 300), exp('2027-04-01', 400)], '2027-03')).toBe(500));
  it('computes left, progress and days left for the current month', () => {
    const s = monthSummary({ expenses: [exp('2027-03-02', 100000), exp('2027-03-16', 18740)], bucketChanges, month: '2027-03', today: '2027-03-17' });
    expect(s).toMatchObject({ month: '2027-03', bucketCents: 180000, spentCents: 118740, leftCents: 61260, over: false,
      isCurrent: true, dayOfMonth: 17, daysInMonth: 31, daysLeft: 14 });
    expect(s.progress).toBeCloseTo(0.6597, 3);
  });
  it('reports over budget and caps progress at 1', () => {
    const s = monthSummary({ expenses: [exp('2027-03-02', 188240)], bucketChanges, month: '2027-03', today: '2027-03-17' });
    expect(s).toMatchObject({ leftCents: -8240, over: true, progress: 1 });
  });
  it('spending exactly the bucket is not over', () =>
    expect(monthSummary({ expenses: [exp('2027-03-02', 180000)], bucketChanges, month: '2027-03', today: '2027-03-17' })).toMatchObject({ leftCents: 0, over: false }));
  it('a zero bucket gives zero progress', () =>
    expect(monthSummary({ expenses: [], bucketChanges: [], month: '2027-03', today: '2027-03-17' })).toMatchObject({ bucketCents: 0, progress: 0, over: false }));
  it('a zero amount is no bucket: spending is never over it', () =>
    expect(monthSummary({ expenses: [exp('2027-03-02', 500)], bucketChanges: [{ month: '2027-03', amountCents: 0 }], month: '2027-03', today: '2027-03-17' }))
      .toMatchObject({ hasBucket: false, spentCents: 500, over: false, progress: 0 }));
  it('turning the bucket off leaves closed months with theirs, and a later one starts again', () => {
    const changes = setBucket(setBucket([{ month: '2027-01', amountCents: 180000 }], '2027-03', 0), '2027-05', 90000);
    const has = (month: string) => monthSummary({ expenses: [], bucketChanges: changes, month, today: '2027-05-17' }).hasBucket;
    expect(['2027-02', '2027-03', '2027-04', '2027-05'].map(has)).toEqual([true, false, false, true]);
  });
  it('progress is never below zero', () =>
    expect(monthSummary({ expenses: [exp('2027-03-02', -500)], bucketChanges, month: '2027-03', today: '2027-03-17' }).progress).toBe(0));
  it('a past month has no day counters', () =>
    expect(monthSummary({ expenses: [], bucketChanges, month: '2027-02', today: '2027-03-17' })).toMatchObject({ isCurrent: false, dayOfMonth: null, daysLeft: null }));
});

describe('period rollover', () => {
  const bucketChanges: BucketChange[] = [{ month: '2026-12', amountCents: 180000 }];
  it('the last day of a month still counts in that month', () => {
    const s = monthSummary({ expenses: [exp('2027-01-31', 5000)], bucketChanges, month: '2027-01', today: '2027-01-31' });
    expect(s).toMatchObject({ spentCents: 5000, daysLeft: 0 });
  });
  it('the 1st starts a full bucket', () => {
    const expenses = [exp('2027-01-31', 5000), exp('2027-02-01', 700)];
    const s = monthSummary({ expenses, bucketChanges, month: '2027-02', today: '2027-02-01' });
    expect(s).toMatchObject({ spentCents: 700, leftCents: 179300, daysLeft: 27 });
  });
  it('an overspent month takes nothing from the next one', () => {
    const expenses = [exp('2027-01-15', 250000), exp('2027-02-03', 1000)];
    expect(monthSummary({ expenses, bucketChanges, month: '2027-01', today: '2027-02-03' }).leftCents).toBe(-70000);
    expect(monthSummary({ expenses, bucketChanges, month: '2027-02', today: '2027-02-03' }).leftCents).toBe(179000);
  });
  it('an underspent month gives nothing to the next one', () => {
    const expenses = [exp('2027-01-15', 1000)];
    expect(monthSummary({ expenses, bucketChanges, month: '2027-02', today: '2027-02-01' }).leftCents).toBe(180000);
  });
  it('December and the following January are separate periods', () => {
    const expenses = [exp('2026-12-31', 9000), exp('2027-01-01', 400)];
    expect(monthSummary({ expenses, bucketChanges, month: '2026-12', today: '2027-01-01' }).spentCents).toBe(9000);
    expect(monthSummary({ expenses, bucketChanges, month: '2027-01', today: '2027-01-01' })).toMatchObject({ spentCents: 400, isCurrent: true, daysLeft: 30 });
  });
  it('a leap-year February has 29 days', () =>
    expect(monthSummary({ expenses: [], bucketChanges, month: '2028-02', today: '2028-02-01' })).toMatchObject({ daysInMonth: 29, daysLeft: 28 }));
  it('an entry backdated into a closed month changes that month only', () => {
    const before = [exp('2027-02-10', 1000)];
    const after = [...before, exp('2027-01-20', 2500)];
    expect(monthSummary({ expenses: after, bucketChanges, month: '2027-01', today: '2027-02-10' }).spentCents).toBe(2500);
    expect(monthSummary({ expenses: after, bucketChanges, month: '2027-02', today: '2027-02-10' }).spentCents)
      .toBe(monthSummary({ expenses: before, bucketChanges, month: '2027-02', today: '2027-02-10' }).spentCents);
  });
});
