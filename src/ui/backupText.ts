import { backupFileName } from '../core/backup';
import { toLocalDate } from '../core/dates';
import { formatCents } from '../core/money';
import type { AppData, Cents, LocalDate } from '../core/types';
import { monthDay } from './format';

/** The largest file the restore reads. A year of daily expenses is a small fraction of this. */
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
export const TOO_LARGE = 'This file is too large to be a budget backup.';
export const RESTORE_FAILED = 'Could not restore. Nothing was changed.';
const DAMAGED = 'This backup is damaged: ';

/** `1 expense`, `0 sweeps`, `3 categories`. */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** `Mar 17, 2027`. */
function fullDate(date: LocalDate): string {
  return `${monthDay(date)}, ${date.slice(0, 4)}`;
}

/** What a backup holds: `1 expense, 0 sweeps and 3 categories`. */
export function holdsLine({ expenses, sweeps, categories }: { expenses: number; sweeps: number; categories: number }): string {
  return `${counted(expenses, 'expense', 'expenses')}, ${counted(sweeps, 'sweep', 'sweeps')} and ${counted(categories, 'category', 'categories')}`;
}

/** The dates a backup's expenses span: `From Mar 16 to Mar 17, 2027`, `On Mar 17, 2027`, or `No expenses`. */
export function rangeLine(first: LocalDate | null, last: LocalDate | null): string {
  if (first === null || last === null) return 'No expenses';
  if (first === last) return `On ${fullDate(first)}`;
  const start = first.slice(0, 4) === last.slice(0, 4) ? monthDay(first) : fullDate(first);
  return `From ${start} to ${fullDate(last)}`;
}

/** When the backup was made: `Made on Mar 17, 2027`. */
export function madeOnLine(date: LocalDate): string {
  return `Made on ${fullDate(date)}`;
}

/** `a`, `a and b`, `a, b and c`. */
function listed(parts: string[]): string {
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * The review's red panel: everything a restore takes off the phone, in one sentence (kinds with
 * none are left out; "all" goes when any count is one), or that there is nothing logged to lose.
 */
export function removesLine({ expenses, sweeps, categories }: { expenses: number; sweeps: number; categories: number }): string {
  if (expenses === 0 && sweeps === 0) return 'Nothing is logged on this phone yet.';
  const counts = [[expenses, 'expense', 'expenses'], [sweeps, 'sweep', 'sweeps'], [categories, 'category', 'categories']] as const;
  const shown = counts.filter(([n]) => n > 0);
  const all = shown.every(([n]) => n > 1) ? 'all ' : '';
  return `Removes ${all}${listed(shown.map(([n, one, many]) => counted(n, one, many)))} on this phone.`;
}

type Entries = Pick<AppData, 'expenses' | 'sweeps'>;

/**
 * How many of the phone's expenses and sweeps the backup also holds, matched by kind and id. One
 * logged after the backup was made, even later the same day, or one from another phone's budget,
 * is not among them.
 */
export function alsoInBackup(phone: Entries, backup: Entries): number {
  const expenses = new Set(backup.expenses.map((e) => e.id));
  const sweeps = new Set(backup.sweeps.map((s) => s.id));
  return phone.expenses.filter((e) => expenses.has(e.id)).length + phone.sweeps.filter((s) => sweeps.has(s.id)).length;
}

/** `4 of them are also in the backup.`, `All of them are also in the backup.`; null when none are. */
export function alsoInBackupLine(count: number, total: number): string | null {
  if (count === 0 || total === 0) return null;
  if (count >= total) return 'All of them are also in the backup.';
  return `${count} of them ${count === 1 ? 'is' : 'are'} also in the backup.`;
}

/** `Monthly bucket: $1,800.00 becomes $1,500.00.`, with `none` for a side without a bucket; null when the two match. */
export function bucketLine(nowCents: Cents, backupCents: Cents): string | null {
  if (nowCents === backupCents) return null;
  const amount = (cents: Cents) => (cents > 0 ? formatCents(cents) : 'none');
  return `Monthly bucket: ${amount(nowCents)} becomes ${amount(backupCents)}.`;
}

const UNKNOWN_CATEGORY = /^This backup is damaged: expense \d+ has an unknown category\.$/;

/**
 * Why an export handed nothing out. An expense in a category the phone lacks (History lists it as
 * "No category") gets a line the person can act on; any other reason is the gate's own, without its
 * "damaged" opening, since it names a position in a file the person cannot see.
 */
export function exportRefusedLine(gateError: string): string {
  if (UNKNOWN_CATEGORY.test(gateError)) return 'An expense in History shows no category. Give it a category, then export again.';
  const reason = gateError.startsWith(DAMAGED) ? gateError.slice(DAMAGED.length) : gateError;
  return `This phone's data has a problem, so no backup was made: ${reason}`;
}

/** The local calendar date of a backup's export time. */
export function exportDate(exportedAt: string): LocalDate {
  return toLocalDate(new Date(exportedAt));
}

/** The backup's name on the share sheet: plain text, since Chrome on Android will not share `.json`. */
export function backupShareName(today: LocalDate): string {
  return backupFileName(today).replace(/\.json$/, '.txt');
}

export function csvFileName(today: LocalDate): string {
  return `budget-expenses-${today}.csv`;
}
