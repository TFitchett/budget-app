import type { LocalDate, YearMonth } from './types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function parts(text: string): number[] {
  return text.split('-').map(Number);
}

function fromParts(y: number, m: number, d: number): LocalDate {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

export function toLocalDate(d: Date): LocalDate {
  return fromParts(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function monthOf(date: LocalDate): YearMonth {
  return date.slice(0, 7);
}

export function daysInMonth(month: YearMonth): number {
  const [y = 0, m = 1] = parts(month);
  return new Date(y, m, 0).getDate();
}

export function addMonths(month: YearMonth, n: number): YearMonth {
  const [y = 0, m = 1] = parts(month);
  const d = new Date(y, m - 1 + n, 1);
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}`;
}

export function addDays(date: LocalDate, n: number): LocalDate {
  const [y = 0, m = 1, d = 1] = parts(date);
  return toLocalDate(new Date(y, m - 1, d + n));
}

export function isValidLocalDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y = 0, m = 0, d = 0] = parts(text);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function monthLabel(month: YearMonth): string {
  const [y = 0, m = 1] = parts(month);
  return `${MONTHS[m - 1] ?? ''} ${y}`;
}

/** `Today`, `Yesterday`, `Mon, Mar 15`, or `Sun, Mar 12, 2028` when the year is not today's. */
export function dayLabel(date: LocalDate, today: LocalDate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  const [y = 0, m = 1, d = 1] = parts(date);
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()] ?? '';
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : `, ${y}`;
  return `${weekday}, ${(MONTHS[m - 1] ?? '').slice(0, 3)} ${d}${year}`;
}
