import { isValidLocalDate } from './dates';
import { MAX_CENTS } from './money';
import type { Cents, LocalDate } from './types';

/** The two people of a pair. Every record names them this way, so both phones read it alike. */
export type Who = 'a' | 'b';
export const otherOf = (who: Who): Who => (who === 'a' ? 'b' : 'a');

interface EntryBase { id: string; createdAt: number; addedBy: Who; deleted: boolean }
/** A shared expense: `aCents` and `bCents` always add up to `totalCents`. `category` is the name it was filed under. */
export interface SharedExpense extends EntryBase {
  kind: 'expense'; totalCents: Cents; aCents: Cents; bCents: Cents; paidBy: Who; category: string; date: LocalDate; note: string;
}
/** A payment from `from` to the other person, made outside the app. */
export interface Payoff extends EntryBase { kind: 'payoff'; amountCents: Cents; from: Who; date: LocalDate; note: string }
/** The two names, one record that both phones hold. */
export interface Names extends EntryBase { kind: 'names'; a: string; b: string }
export type SharedEntry = SharedExpense | Payoff | Names;
export const NAMES_ID = 'names';

/** What the other phone is told when the entry reaches the server: once, for an add. */
export type NoticeKind = 'added' | 'paid';
/**
 * An entry as this phone keeps it. `seq` is the server's number for the version held (0 before the
 * first sync). `rev` marks a change the server has not confirmed: each edit gets a new one.
 */
export interface StoredEntry { entry: SharedEntry; seq: number; rev: string | null; notice?: NoticeKind }
/** The shared book, and which of the two people owns this phone. */
export interface SharedBook { me: Who; items: StoredEntry[] }

export const shareOf = (e: SharedExpense, who: Who): Cents => (who === 'a' ? e.aCents : e.bCents);

/** How an expense is split: `who`'s share, as a percent in hundredths (5000 is 50%) or in cents. */
export type Split = { who: Who } & ({ unit: 'percent'; hundredths: number } | { unit: 'cents'; cents: Cents });

/** Both shares of `totalCents`. A percent rounds in the payer's hands: the payer takes the odd cent. Null when the split does not fit the total. */
export function splitShares(totalCents: Cents, split: Split, paidBy: Who): { aCents: Cents; bCents: Cents } | null {
  const ower = otherOf(paidBy);
  let owed: Cents;
  if (split.unit === 'percent') {
    if (split.hundredths < 0 || split.hundredths > 10000) return null;
    const percent = split.who === ower ? split.hundredths : 10000 - split.hundredths;
    owed = Math.floor((totalCents * percent) / 10000);
  } else {
    if (split.cents < 0 || split.cents > totalCents) return null;
    owed = split.who === ower ? split.cents : totalCents - split.cents;
  }
  return ower === 'a' ? { aCents: owed, bCents: totalCents - owed } : { aCents: totalCents - owed, bCents: owed };
}

/** The split an entry was most likely made with: the whole percent that gives its shares, or else `who`'s cents. */
export function splitFrom(e: Pick<SharedExpense, 'totalCents' | 'aCents' | 'bCents' | 'paidBy'>, who: Who): Split {
  const mine = who === 'a' ? e.aCents : e.bCents;
  if (e.totalCents > 0) {
    const near = Math.round((mine * 100) / e.totalCents);
    // 50 first: a small total can match several percents, and half is what people mean.
    for (const percent of [50, near, near - 1, near + 1]) {
      if (percent < 0 || percent > 100) continue;
      const split: Split = { who, unit: 'percent', hundredths: percent * 100 };
      if (splitShares(e.totalCents, split, e.paidBy)?.aCents === e.aCents) return split;
    }
  }
  return { who, unit: 'cents', cents: mine };
}

export const liveEntries = (book: SharedBook): (SharedExpense | Payoff)[] =>
  book.items.map((i) => i.entry).filter((e): e is SharedExpense | Payoff => e.kind !== 'names' && !e.deleted);

/** What the other person owes `book.me`, in cents; below zero when `me` owes. */
export function balanceOf(book: SharedBook): Cents {
  let owed = 0;
  for (const e of liveEntries(book)) {
    if (e.kind === 'expense') owed += e.paidBy === book.me ? shareOf(e, otherOf(book.me)) : -shareOf(e, book.me);
    else owed += e.from === book.me ? e.amountCents : -e.amountCents;
  }
  return owed;
}

export function namesOf(book: SharedBook): { me: string; other: string } {
  const names = book.items.find((i) => i.entry.kind === 'names')?.entry as Names | undefined;
  if (!names) return { me: 'You', other: 'the other person' };
  return book.me === 'a' ? { me: names.a, other: names.b } : { me: names.b, other: names.a };
}

/** The same entry seen by the other letter: what was `a`'s is `b`'s. */
export function swapEntry(e: SharedEntry): SharedEntry {
  const base = { addedBy: otherOf(e.addedBy) };
  if (e.kind === 'names') return { ...e, ...base, a: e.b, b: e.a };
  if (e.kind === 'payoff') return { ...e, ...base, from: otherOf(e.from) };
  return { ...e, ...base, aCents: e.bCents, bCents: e.aCents, paidBy: otherOf(e.paidBy) };
}

/** True when both hold the same content, whatever order their fields were written in. */
export const sameEntry = (x: SharedEntry, y: SharedEntry): boolean => x === y || JSON.stringify(checkEntry(x)) === JSON.stringify(checkEntry(y));

const MAX_TEXT = 1000;
const MAX_NAME = 100;
const isCents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_CENTS;
const isWho = (v: unknown): v is Who => v === 'a' || v === 'b';
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const isName = (v: unknown): v is string => isText(v, MAX_NAME) && v.trim() !== '';

/** An entry rebuilt from its checked fields, or null. Everything from the server or a backup passes here. */
export function checkEntry(value: unknown): SharedEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const { id, createdAt, addedBy, deleted } = v;
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return null;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || !isWho(addedBy) || typeof deleted !== 'boolean') return null;
  const base = { id, createdAt, addedBy, deleted };
  if (v.kind === 'names') return id === NAMES_ID && isName(v.a) && isName(v.b) ? { ...base, kind: 'names', a: v.a, b: v.b } : null;
  if (id === NAMES_ID || typeof v.date !== 'string' || !isValidLocalDate(v.date) || !isText(v.note, MAX_TEXT)) return null;
  const { date, note } = v as { date: string; note: string };
  if (v.kind === 'payoff') return isCents(v.amountCents) && isWho(v.from) ? { ...base, kind: 'payoff', amountCents: v.amountCents, from: v.from, date, note } : null;
  if (v.kind !== 'expense') return null;
  const { totalCents, aCents, bCents, paidBy, category } = v;
  if (!isCents(totalCents) || !isCents(aCents) || !isCents(bCents) || aCents + bCents !== totalCents || !isWho(paidBy) || !isName(category)) return null;
  return { ...base, kind: 'expense', totalCents, aCents, bCents, paidBy, category, date, note };
}

/** A backup's book, or null when any part of it is not one. Restored entries count as not yet synced to any server. */
export function checkBook(value: unknown): SharedBook | null {
  if (typeof value !== 'object' || value === null) return null;
  const { me, entries } = value as { me?: unknown; entries?: unknown };
  if (!isWho(me) || !Array.isArray(entries)) return null;
  const seen = new Set<string>();
  const items: StoredEntry[] = [];
  for (const raw of entries) {
    const entry = checkEntry(raw);
    if (!entry || seen.has(entry.id)) return null;
    seen.add(entry.id);
    items.push({ entry, seq: 0, rev: null });
  }
  return { me, items };
}
