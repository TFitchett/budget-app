import { describe, expect, it } from 'vitest';
import { addDays, addMonths, dayLabel, daysInMonth, isValidLocalDate, monthLabel, monthOf, toLocalDate } from '../../src/core/dates';

describe('dates', () => {
  it('reads the local calendar date late at night', () => expect(toLocalDate(new Date(2027, 2, 17, 23, 59))).toBe('2027-03-17'));
  it('reads the local calendar date at midnight', () => expect(toLocalDate(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01'));
  it('monthOf', () => expect(monthOf('2027-03-17')).toBe('2027-03'));
  it.each([['2027-02', 28], ['2028-02', 29], ['2027-12', 31], ['2027-04', 30]])('daysInMonth %s', (m, n) => expect(daysInMonth(m)).toBe(n));
  it.each([['2026-12', 1, '2027-01'], ['2027-01', -1, '2026-12'], ['2027-03', 12, '2028-03'], ['2027-03', 0, '2027-03']])(
    'addMonths %s %i', (m, n, out) => expect(addMonths(m, n)).toBe(out));
  it.each([['2027-03-01', -1, '2027-02-28'], ['2026-12-31', 1, '2027-01-01'], ['2028-02-28', 1, '2028-02-29']])(
    'addDays %s %i', (d, n, out) => expect(addDays(d, n)).toBe(out));
  it.each([['2028-02-29', true], ['2027-02-29', false], ['2027-13-01', false], ['2027-3-1', false], ['nope', false]])(
    'isValidLocalDate %s', (d, ok) => expect(isValidLocalDate(d)).toBe(ok));
  it('monthLabel', () => expect(monthLabel('2027-03')).toBe('March 2027'));
  it('dayLabel', () => {
    expect(dayLabel('2027-03-17', '2027-03-17')).toBe('Today');
    expect(dayLabel('2027-03-16', '2027-03-17')).toBe('Yesterday');
    expect(dayLabel('2027-03-15', '2027-03-17')).toBe('Mon, Mar 15');
  });
  it('dayLabel names the year when it differs from today\'s', () => {
    expect(dayLabel('2028-03-12', '2027-03-17')).toBe('Sun, Mar 12, 2028');
    expect(dayLabel('2026-11-30', '2027-03-17')).toBe('Mon, Nov 30, 2026');
    expect(dayLabel('2027-12-31', '2027-03-17')).toBe('Fri, Dec 31');
    expect(dayLabel('2026-12-31', '2027-01-01')).toBe('Yesterday');
    expect(dayLabel('2028-01-01', '2028-01-01')).toBe('Today');
  });
});
