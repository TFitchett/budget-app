import { monthOf } from './dates';
import type { Cents, LocalDate, Sweep } from './types';

export function savingsTallies(sweeps: Sweep[], today: LocalDate): { monthCents: Cents; yearCents: Cents; allTimeCents: Cents } {
  const month = monthOf(today);
  const year = today.slice(0, 4);
  let monthCents = 0;
  let yearCents = 0;
  let allTimeCents = 0;
  for (const s of sweeps) {
    allTimeCents += s.amountCents;
    if (s.date.slice(0, 4) === year) yearCents += s.amountCents;
    if (monthOf(s.date) === month) monthCents += s.amountCents;
  }
  return { monthCents, yearCents, allTimeCents };
}
