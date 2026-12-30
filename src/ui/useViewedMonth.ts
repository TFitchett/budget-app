import { useCallback, useEffect, useState } from 'preact/hooks';
import { monthOf } from '../core/dates';
import type { Expense, LocalDate, YearMonth } from '../core/types';

export interface ViewedMonth {
  /** The month on screen. */
  month: YearMonth;
  /** Today's month. */
  current: YearMonth;
  /** The furthest month Next month reaches: today's, or a later one that holds an expense. */
  last: YearMonth;
  goTo: (month: YearMonth) => void;
}

/**
 * The month Home and History show, shared so paging on one carries to the other. It is held as
 * `null` while it is the current month, so it follows `today` across midnight into a new month; a
 * past month picked with Previous stays put. Next month reaches past today's month only as far as
 * the latest month holding an expense, so an entry dated ahead (a slip of the year included) can
 * always be found. A future month in view goes back to following today once nothing is left at or
 * after it: its last entry deleted or dated elsewhere.
 */
export function useViewedMonth(today: LocalDate, expenses: Expense[]): ViewedMonth {
  const [picked, setPicked] = useState<YearMonth | null>(null);
  const current = monthOf(today);
  const latest = expenses.reduce((max, e) => (e.date > max ? e.date : max), today);
  const last = monthOf(latest);
  // Today's month, or a future month with nothing left at or after it, follows today.
  const follows = picked === null || picked === current || (picked > current && picked > last);

  useEffect(() => {
    if (picked !== null && follows) setPicked(null);
  }, [picked, follows]);

  const goTo = useCallback((next: YearMonth) => {
    if (next > last) return;
    setPicked(next === current ? null : next);
  }, [current, last]);

  return { month: follows || picked === null ? current : picked, current, last, goTo };
}
