import { addDays, monthLabel } from '../core/dates';
import { formatCents } from '../core/money';
import type { Cents, LocalDate, YearMonth } from '../core/types';

/** `February` for `2027-02`. */
export function monthName(month: YearMonth): string {
  return monthLabel(month).split(' ')[0] ?? '';
}

/** A backup this many days old, or none at all, is stale: Home links to Backup, and Backup says so. */
export const STALE_BACKUP_DAYS = 30;

/** The age of the last backup, as Home's backup line and the Settings row say it: `Last backup 12 days ago`, `No backup yet`. */
export function backupAgeText(age: number | null): string {
  return age === null ? 'No backup yet'
    : age === 0 ? 'Last backup today'
    : age === 1 ? 'Last backup yesterday'
    : `Last backup ${age} days ago`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * `Apr 10` for `2027-04-10`, read from the string itself so no time zone can shift the day. Given
 * `today` in another year, the year joins it: `Mar 12, 2028`. Without `today` (a row under its
 * year's heading) it never does.
 */
export function monthDay(date: LocalDate, today?: LocalDate): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? '';
  const year = today === undefined || date.slice(0, 4) === today.slice(0, 4) ? '' : `, ${date.slice(0, 4)}`;
  return `${month} ${Number(date.slice(8, 10))}${year}`;
}

/** The date a toast names: nothing for today, ` for yesterday`, ` for Mar 2` or ` for Mar 2, 2028`. */
function forDate(date: LocalDate, today: LocalDate): string {
  if (date === today) return '';
  return date === addDays(today, -1) ? ' for yesterday' : ` for ${monthDay(date, today)}`;
}

/** The toast after a new expense ("Saved" is kept for savings): the date joins it only when the expense is not dated today. */
export function savedMessage(amountCents: Cents, categoryName: string, date: LocalDate, today: LocalDate): string {
  return `Added ${formatCents(amountCents)} to ${categoryName}${forDate(date, today)}`;
}

/** The toast after an edit, with the entry's new amount, category and date. */
export function updatedMessage(amountCents: Cents, categoryName: string, date: LocalDate, today: LocalDate): string {
  return `Updated ${formatCents(amountCents)} in ${categoryName}${forDate(date, today)}`;
}

/** The toast after a delete. */
export function deletedMessage(amountCents: Cents, categoryName: string): string {
  return `Deleted ${formatCents(amountCents)} from ${categoryName}`;
}

/** The toast after a new sweep, dated as `savedMessage` dates an entry. */
export function sweepSavedMessage(amountCents: Cents, date: LocalDate, today: LocalDate): string {
  return `Saved ${formatCents(amountCents)} to savings${forDate(date, today)}`;
}

/** The toast after a sweep's edit, with its new amount and date. */
export function sweepUpdatedMessage(amountCents: Cents, date: LocalDate, today: LocalDate): string {
  return `Updated a ${formatCents(amountCents)} sweep${forDate(date, today)}`;
}

/** The toast after a sweep's delete. */
export function sweepDeletedMessage(amountCents: Cents): string {
  return `Deleted a ${formatCents(amountCents)} sweep`;
}
