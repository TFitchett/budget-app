import type { Expense } from '../core/types';

type Dated = Pick<Expense, 'date' | 'createdAt'>;

/**
 * The one order for lists of entries, on Home and in History: the latest date first, then the
 * latest logged first within a day. A future date sorts ahead of today. Returns a new array.
 */
export function newestFirst<T extends Dated>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
}
