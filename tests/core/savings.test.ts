import { expect, it } from 'vitest';
import { savingsTallies } from '../../src/core/savings';
import type { Sweep } from '../../src/core/types';

const sweep = (date: string, amountCents: number): Sweep => ({ id: date, amountCents, date, note: '', createdAt: 0 });

it('tallies this month, this year and all time', () => {
  const sweeps = [sweep('2026-12-31', 245000), sweep('2027-01-31', 40000), sweep('2027-02-28', 40000), sweep('2027-03-05', 40000)];
  expect(savingsTallies(sweeps, '2027-03-17')).toEqual({ monthCents: 40000, yearCents: 120000, allTimeCents: 365000 });
});
it('is zero with no sweeps', () => expect(savingsTallies([], '2027-03-17')).toEqual({ monthCents: 0, yearCents: 0, allTimeCents: 0 }));
it('a sweep dated later this year counts in the year, not the month', () =>
  expect(savingsTallies([sweep('2027-06-01', 100)], '2027-03-17')).toEqual({ monthCents: 0, yearCents: 100, allTimeCents: 100 }));
