import { monthOf } from './dates';
import type { Category, Cents, Expense, YearMonth } from './types';

export interface LegendRow { categoryId: string; name: string; colorIndex: number; cents: Cents; percent: number }
export interface DonutSlice { key: string; label: string; colorIndex: number | null; cents: Cents; percent: number }

/** Whole-number percents by largest remainder; sums to 100 when any amount is above zero. Ties go to the earlier entry. */
export function sharePercents(amounts: number[]): number[] {
  const total = amounts.reduce((t, a) => t + a, 0);
  if (total <= 0) return amounts.map(() => 0);
  const floors = amounts.map((a) => Math.floor((a * 100) / total));
  const remainders = amounts.map((a, i) => ({ i, r: (a * 100) % total }));
  remainders.sort((x, y) => y.r - x.r || x.i - y.i);
  let left = 100 - floors.reduce((t, f) => t + f, 0);
  for (const { i } of remainders) {
    if (left <= 0) break;
    floors[i] = (floors[i] ?? 0) + 1;
    left--;
  }
  return floors;
}

export function legendRows(expenses: Expense[], categories: Category[], month: YearMonth): LegendRow[] {
  const sums = new Map<string, Cents>();
  for (const e of expenses) {
    if (monthOf(e.date) === month) sums.set(e.categoryId, (sums.get(e.categoryId) ?? 0) + e.amountCents);
  }
  const rows = categories
    .filter((c) => (sums.get(c.id) ?? 0) > 0)
    .sort((a, b) => (sums.get(b.id) ?? 0) - (sums.get(a.id) ?? 0) || a.order - b.order);
  const percents = sharePercents(rows.map((c) => sums.get(c.id) ?? 0));
  return rows.map((c, i) => ({ categoryId: c.id, name: c.name, colorIndex: c.colorIndex, cents: sums.get(c.id) ?? 0, percent: percents[i] ?? 0 }));
}

/** Top (maxSlices - 1) rows plus one "Everything else" slice when there are more than maxSlices rows. */
export function donutSlices(rows: LegendRow[], maxSlices = 7): DonutSlice[] {
  const toSlice = (r: LegendRow): DonutSlice => ({ key: r.categoryId, label: r.name, colorIndex: r.colorIndex, cents: r.cents, percent: r.percent });
  if (rows.length <= maxSlices) return rows.map(toSlice);
  const kept = rows.slice(0, maxSlices - 1).map(toSlice);
  const folded = rows.slice(maxSlices - 1);
  return [...kept, {
    key: 'else',
    label: 'Everything else',
    colorIndex: null,
    cents: folded.reduce((t, r) => t + r.cents, 0),
    percent: folded.reduce((t, r) => t + r.percent, 0),
  }];
}
