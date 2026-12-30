import { daysInMonth, monthOf } from './dates';
import type { BucketChange, Cents, Expense, LocalDate, YearMonth } from './types';

export interface MonthSummary {
  month: YearMonth; bucketCents: Cents; spentCents: Cents; leftCents: Cents;
  hasBucket: boolean;          // false when the month's bucket is 0: nothing to be left of, or over
  over: boolean;
  progress: number;            // spent / bucket, capped at 1; 0 without a bucket
  isCurrent: boolean; dayOfMonth: number | null; daysInMonth: number; daysLeft: number | null;
}

function sorted(changes: BucketChange[]): BucketChange[] {
  return [...changes].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
}

export function bucketFor(changes: BucketChange[], month: YearMonth): Cents {
  const list = sorted(changes);
  let found = list[0];
  for (const change of list) {
    if (change.month <= month) found = change;
  }
  return found?.amountCents ?? 0;
}

export function setBucket(changes: BucketChange[], currentMonth: YearMonth, amountCents: Cents): BucketChange[] {
  const rest = changes.filter((c) => c.month !== currentMonth);
  return sorted([...rest, { month: currentMonth, amountCents }]);
}

export function spentIn(expenses: Expense[], month: YearMonth): Cents {
  return expenses.reduce((sum, e) => (monthOf(e.date) === month ? sum + e.amountCents : sum), 0);
}

export function monthSummary(input: { expenses: Expense[]; bucketChanges: BucketChange[]; month: YearMonth; today: LocalDate }): MonthSummary {
  const { expenses, bucketChanges, month, today } = input;
  const bucketCents = bucketFor(bucketChanges, month);
  const spentCents = spentIn(expenses, month);
  const leftCents = bucketCents - spentCents;
  const hasBucket = bucketCents > 0;
  const days = daysInMonth(month);
  const isCurrent = monthOf(today) === month;
  const dayOfMonth = isCurrent ? Number(today.slice(8, 10)) : null;
  return {
    month, bucketCents, spentCents, leftCents,
    hasBucket,
    over: hasBucket && leftCents < 0,
    progress: hasBucket ? Math.max(0, Math.min(1, spentCents / bucketCents)) : 0,
    isCurrent, dayOfMonth, daysInMonth: days,
    daysLeft: dayOfMonth === null ? null : days - dayOfMonth,
  };
}
