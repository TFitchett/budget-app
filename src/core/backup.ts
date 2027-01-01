import { PALETTE_SIZE } from './catalog';
import { isValidLocalDate } from './dates';
import { MAX_CENTS } from './money';
import { checkBook } from './shared';
import type { AppData, BackupFile, BucketChange, Category, Expense, LocalDate, Sweep } from './types';

export interface BackupSummary { expenses: number; sweeps: number; categories: number; firstDate: LocalDate | null; lastDate: LocalDate | null; exportedAt: string }
export type ParseResult = { ok: true; backup: BackupFile; summary: BackupSummary } | { ok: false; error: string };

const NOT_A_BACKUP = 'This file is not a budget backup.';
const NEWER = 'This backup comes from a newer version of the app. Update the app, then restore.';
const MAX_NOTE = 1000;
const MAX_NAME = 100;

class Damaged extends Error {}
const damaged = (problem: string): never => {
  throw new Damaged(`This backup is damaged: ${problem}`);
};

export function buildBackup(data: AppData, exportedAtIso: string): BackupFile {
  const { shared, ...rest } = data;
  return {
    app: 'budget-app', schemaVersion: 1, exportedAt: exportedAtIso, ...rest,
    ...(shared ? { shared: { me: shared.me, entries: shared.items.map((i) => i.entry) } } : {}),
  };
}

// Restore validator. Every field in types.ts must be listed in these checks,
// or restore drops it: records are rebuilt from the checked fields only.
type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_CENTS;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isDate = (v: unknown): v is string => typeof v === 'string' && isValidLocalDate(v);
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && isValidLocalDate(`${v}-01`);

function records(value: unknown, label: string): Raw[] {
  if (!Array.isArray(value)) return damaged(`${label} list is missing.`);
  return value.map((item, i) => (isRecord(item) ? item : damaged(`${label} ${i + 1} is not a record.`)));
}

function checkId(raw: Raw, label: string, i: number, seen: Set<string>): string {
  const id = raw.id;
  if (typeof id !== 'string' || id === '') return damaged(`${label} ${i + 1} has no id.`);
  if (seen.has(id)) return damaged(`${label} ${i + 1} repeats an id.`);
  seen.add(id);
  return id;
}

// The fields an expense and a sweep share.
function checkEntry(raw: Raw, label: string, i: number, seen: Set<string>): Sweep {
  const id = checkId(raw, label, i, seen);
  if (!isCents(raw.amountCents)) return damaged(`${label} ${i + 1} has an invalid amount.`);
  if (!isDate(raw.date)) return damaged(`${label} ${i + 1} has an invalid date.`);
  if (typeof raw.note !== 'string' || raw.note.length > MAX_NOTE) return damaged(`${label} ${i + 1} has an invalid note.`);
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) return damaged(`${label} ${i + 1} has an invalid creation time.`);
  return { id, amountCents: raw.amountCents, date: raw.date, note: raw.note, createdAt: raw.createdAt };
}

function checkSweeps(value: unknown): Sweep[] {
  const seen = new Set<string>();
  return records(value, 'sweep').map((raw, i) => checkEntry(raw, 'sweep', i, seen));
}

function checkExpenses(value: unknown, knownCategories: Set<string>): Expense[] {
  const seen = new Set<string>();
  return records(value, 'expense').map((raw, i) => {
    const base = checkEntry(raw, 'expense', i, seen);
    const categoryId = raw.categoryId;
    if (typeof categoryId !== 'string' || !knownCategories.has(categoryId)) return damaged(`expense ${i + 1} has an unknown category.`);
    return { ...base, categoryId };
  });
}

function checkCategories(value: unknown): Category[] {
  const seen = new Set<string>();
  return records(value, 'category').map((raw, i) => {
    const id = checkId(raw, 'category', i, seen);
    if (typeof raw.name !== 'string' || raw.name.trim() === '' || raw.name.length > MAX_NAME) return damaged(`category ${i + 1} has an invalid name.`);
    if (!isCount(raw.colorIndex)) return damaged(`category ${i + 1} has an invalid color.`);
    if (!isCount(raw.order)) return damaged(`category ${i + 1} has an invalid order.`);
    if (typeof raw.archived !== 'boolean') return damaged(`category ${i + 1} has an invalid archived flag.`);
    // Wrap into the palette so a planted index never names a color the app cannot draw.
    return { id, name: raw.name, colorIndex: raw.colorIndex % PALETTE_SIZE, order: raw.order, archived: raw.archived };
  });
}

function checkSettings(value: unknown): AppData['settings'] {
  if (!isRecord(value)) return damaged('settings are missing.');
  const months = new Set<string>();
  const bucketChanges: BucketChange[] = records(value.bucketChanges, 'bucket change').map((raw, i) => {
    if (!isMonth(raw.month)) return damaged(`bucket change ${i + 1} has an invalid month.`);
    if (months.has(raw.month)) return damaged(`bucket change ${i + 1} repeats a month.`);
    months.add(raw.month);
    if (!isCents(raw.amountCents)) return damaged(`bucket change ${i + 1} has an invalid amount.`);
    return { month: raw.month, amountCents: raw.amountCents };
  });
  const last = value.lastBackupAt;
  if (last !== null && !isDate(last)) return damaged('settings have an invalid last backup date.');
  if (typeof value.setupDone !== 'boolean') return damaged('settings have an invalid setup flag.');
  // The app only exports after setup, and a restored false would reopen first run, where Start wipes the data.
  if (!value.setupDone) return damaged('the settings say setup was never finished.');
  if (bucketChanges.length === 0) return damaged('no monthly bucket is set.');
  return { bucketChanges, lastBackupAt: last, setupDone: value.setupDone };
}

export function parseBackup(text: string): ParseResult {
  let root: unknown;
  try {
    root = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, error: NOT_A_BACKUP };
  }
  if (!isRecord(root) || root.app !== 'budget-app') return { ok: false, error: NOT_A_BACKUP };
  const version = root.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, error: NOT_A_BACKUP };
  if (version > 1) return { ok: false, error: NEWER };

  try {
    const categories = checkCategories(root.categories);
    const expenses = checkExpenses(root.expenses, new Set(categories.map((c) => c.id)));
    const sweeps = checkSweeps(root.sweeps);
    const settings = checkSettings(root.settings);
    const shared = root.shared === undefined ? undefined : checkBook(root.shared) ?? damaged('the shared expenses are invalid.');
    // Checked last so every store problem reports its own field first.
    const exportedAt = root.exportedAt;
    if (typeof exportedAt !== 'string' || !Number.isFinite(Date.parse(exportedAt))) return damaged('the export time is missing or invalid.');
    const backup: BackupFile = { app: 'budget-app', schemaVersion: 1, exportedAt, categories, expenses, sweeps, settings, ...(shared ? { shared: { me: shared.me, entries: shared.items.map((i) => i.entry) } } : {}) };
    const dates = expenses.map((e) => e.date).sort();
    const summary: BackupSummary = {
      expenses: expenses.length,
      sweeps: sweeps.length,
      categories: categories.length,
      firstDate: dates[0] ?? null,
      lastDate: dates[dates.length - 1] ?? null,
      exportedAt,
    };
    return { ok: true, backup, summary };
  } catch (e) {
    if (e instanceof Damaged) return { ok: false, error: e.message };
    throw e;
  }
}

function csvCell(text: string): string {
  const safe = /^\s*[=+\-@]|^[\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(expenses: Expense[], categories: Category[]): string {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const rows = [...expenses]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
    .map((e) => {
      const amount = `${Math.floor(e.amountCents / 100)}.${String(e.amountCents % 100).padStart(2, '0')}`;
      return [e.date, amount, csvCell(names.get(e.categoryId) ?? ''), csvCell(e.note)].join(',');
    });
  return ['date,amount,category,title', ...rows].join('\r\n');
}

export function backupFileName(date: LocalDate): string {
  return `budget-backup-${date}.json`;
}

export function daysSinceBackup(lastBackupAt: LocalDate | null, today: LocalDate): number | null {
  if (lastBackupAt === null) return null;
  const day = (d: LocalDate): number => {
    const [y = 0, m = 1, dd = 1] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, dd) / 86_400_000;
  };
  return Math.max(0, Math.round(day(today) - day(lastBackupAt)));
}
