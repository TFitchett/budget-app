import { namesOf, type Payoff, type SharedBook, type SharedExpense } from '../core/shared';
import { formatCents } from '../core/money';
import type { Cents, LocalDate } from '../core/types';
import { monthDay } from '../ui/format';
import { bothShares } from './actions';

/** `Sam's`, `Alex'`: a name that ends in s takes the apostrophe alone. */
export const possessive = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

export function balanceWords(book: SharedBook, cents: Cents): string {
  const { other } = namesOf(book);
  return cents === 0 ? 'All settled' : cents > 0 ? `${other} owes you` : `You owe ${other}`;
}
export function paidLine(book: SharedBook, e: SharedExpense | Payoff): string {
  const { other } = namesOf(book);
  if (e.kind === 'expense') return e.paidBy === book.me ? 'You paid' : `${other} paid`;
  return e.from === book.me ? `You paid ${other}` : `${other} paid you`;
}
export function sharesLine(book: SharedBook, e: SharedExpense): string {
  const { mine, theirs } = bothShares(e, book.me);
  return `Your share ${formatCents(mine)}, ${possessive(namesOf(book).other)} ${formatCents(theirs)}`;
}

/** `Last synced at 3:05 PM`, `Last synced on Mar 16`. */
export function syncedLine(at: number | null, today: LocalDate, dateOf: (d: Date) => LocalDate): string {
  if (at === null) return 'Not synced yet';
  const when = new Date(at);
  const date = dateOf(when);
  if (date !== today) return `Last synced on ${monthDay(date, today)}`;
  return `Last synced at ${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export function sharedSaved(mine: Cents, total: Cents, category: string): string {
  return mine > 0 ? `Added ${formatCents(mine)} to ${category}, your share of ${formatCents(total)}` : `Added a shared ${formatCents(total)} expense`;
}
export const sharedUpdated = (total: Cents) => `Updated a shared ${formatCents(total)} expense`;
export const sharedDeleted = (total: Cents) => `Deleted a shared ${formatCents(total)} expense`;
export const payoffSaved = (cents: Cents) => `Marked ${formatCents(cents)} as paid off`;
export const payoffUpdated = (cents: Cents) => `Updated a ${formatCents(cents)} payoff`;
export const payoffDeleted = (cents: Cents) => `Deleted a ${formatCents(cents)} payoff`;
