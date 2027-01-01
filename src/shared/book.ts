import {
  NAMES_ID, otherOf, sameEntry, shareOf, swapEntry, type Names, type NoticeKind, type SharedBook, type SharedEntry, type SharedExpense, type StoredEntry, type Who,
} from '../core/shared';
import type { Category, Expense } from '../core/types';
import { addCategory, sameName } from '../ui/categories';
import { upsert } from '../ui/records';

/**
 * This phone's tie to its pair. It stays on the phone: no backup holds it.
 * `cursor` is the last server number this phone has read; 0 asks for everything.
 */
export interface Link {
  code: string; device: string; cursor: number; lastSyncAt: number | null;
  /** Notifications: whether this phone asked for them, and whether they leave out the amount and title. */
  notify: boolean; hideDetails: boolean;
}

/** What the shared changes read and write, all inside one store transaction. */
export interface SharedState { book: SharedBook | null; link: Link | null; categories: Category[]; expenses: Expense[] }
export interface SharedPatch { book?: SharedBook; link?: Link | null; categories?: Category[]; putExpenses?: Expense[]; dropExpenses?: string[] }

/** The ordinary expense that carries this phone's share of a shared one. */
const PREFIX = 'shared:';
export const shareId = (entryId: string): string => PREFIX + entryId;
/** The shared entry behind an expense, or null for a personal one. */
export const sharedIdOf = (expenseId: string): string | null => (expenseId.startsWith(PREFIX) ? expenseId.slice(PREFIX.length) : null);

/**
 * Works out a run of changes to the book as one patch. Every entry it puts also puts, moves or drops
 * this phone's own expense for it, so the budget and the book cannot drift apart.
 */
class Draft {
  readonly items: Map<string, StoredEntry>;
  private categories: Category[];
  private readonly changedCategories = new Map<string, Category>();
  private readonly expenses: Map<string, Expense>;
  private readonly put = new Map<string, Expense>();
  private readonly drop = new Set<string>();

  constructor(state: SharedState, readonly me: Who) {
    this.items = new Map((state.book?.items ?? []).map((i) => [i.entry.id, i]));
    this.categories = state.categories;
    this.expenses = new Map(state.expenses.map((e) => [e.id, e]));
  }

  set(item: StoredEntry, categoryId?: string) {
    this.items.set(item.entry.id, item);
    if (item.entry.kind === 'expense') this.file(item.entry, categoryId);
  }

  /** The category stays where this phone's owner has it; a new share goes by the name it was filed under. */
  private file(e: SharedExpense, categoryId?: string) {
    const id = shareId(e.id);
    const now = this.expenses.get(id);
    const cents = shareOf(e, this.me);
    if (e.deleted || cents === 0) {
      if (now) this.drop.add(id);
      this.put.delete(id);
      this.expenses.delete(id);
      return;
    }
    const known = (c?: string) => c !== undefined && this.categories.some((x) => x.id === c);
    const target = known(categoryId) ? categoryId! : known(now?.categoryId) ? now!.categoryId : this.categoryNamed(e.category);
    const next: Expense = { id, amountCents: cents, categoryId: target, date: e.date, note: e.note, createdAt: e.createdAt };
    if (now && JSON.stringify(now) === JSON.stringify(next)) return;
    this.put.set(id, next);
    this.drop.delete(id);
    this.expenses.set(id, next);
  }

  private categoryNamed(name: string): string {
    const same = this.categories.filter((c) => sameName(c.name, name));
    const found = same.find((c) => !c.archived) ?? same[0];
    if (found) return found.id;
    const id = crypto.randomUUID();
    for (const c of addCategory(this.categories, name, id)) {
      this.changedCategories.set(c.id, c);
      this.categories = upsert(this.categories, c);
    }
    return id;
  }

  patch(link?: Link | null): SharedPatch {
    return {
      book: { me: this.me, items: [...this.items.values()] },
      ...(link !== undefined ? { link } : {}),
      ...(this.changedCategories.size ? { categories: [...this.changedCategories.values()] } : {}),
      ...(this.put.size ? { putExpenses: [...this.put.values()] } : {}),
      ...(this.drop.size ? { dropExpenses: [...this.drop] } : {}),
    };
  }
}

/** Stores one entry as an edit made on this phone, waiting to be sent. `categoryId` is where this phone files its share. */
export function editPatch(state: SharedState, entry: SharedEntry, options: { categoryId?: string; notice?: NoticeKind } = {}): SharedPatch {
  if (!state.book) throw new Error('No shared book');
  const draft = new Draft(state, state.book.me);
  const was = draft.items.get(entry.id);
  // An entry sent before is not announced again.
  const notice = options.notice ?? was?.notice;
  draft.set({ entry, seq: was?.seq ?? 0, rev: crypto.randomUUID(), ...(notice ? { notice } : {}) }, options.categoryId);
  return draft.patch();
}

/** Moves this phone's share to another category. The shared entry is untouched, so the other phone has nothing to hear. */
export function movePatch(state: SharedState, entryId: string, categoryId: string | undefined): SharedPatch {
  const item = state.book?.items.find((i) => i.entry.id === entryId);
  if (!state.book || !item) return {};
  const draft = new Draft(state, state.book.me);
  draft.set(item, categoryId);
  return draft.patch();
}

export interface Pulled { id: string; seq: number; /** Null when it could not be read: it still counts as held by the server. */ entry: SharedEntry | null }

/**
 * Takes in what a sync brought. `sent` maps each entry this phone sent to the edit it sent. An entry
 * edited here since then keeps the edit, which goes out next. `full` marks a sync that asked for
 * everything: whatever the server turns out not to hold is sent to it.
 */
export function pullPatch(state: SharedState, pulled: readonly Pulled[], sent: ReadonlyMap<string, string>, full: boolean, now: number): SharedPatch {
  const { book, link } = state;
  if (!book || !link) return {};
  const draft = new Draft(state, book.me);
  const onServer = new Set<string>();
  let cursor = link.cursor;
  let changed = false;
  for (const { id, seq, entry } of pulled) {
    onServer.add(id);
    cursor = Math.max(cursor, seq);
    const was = draft.items.get(id);
    if (!entry || (was && was.seq >= seq)) continue;
    changed = true;
    if (was?.rev && sent.get(id) !== was.rev) {
      draft.set({ ...was, seq, ...(sent.has(id) ? { notice: undefined } : {}) });
      continue;
    }
    draft.set({ entry: was && sameEntry(was.entry, entry) ? was.entry : entry, seq, rev: null });
  }
  if (full) {
    for (const item of [...draft.items.values()]) {
      if (onServer.has(item.entry.id) || item.rev) continue;
      changed = true;
      draft.set({ ...item, rev: crypto.randomUUID() });
    }
  }
  const nextLink: Link = { ...link, cursor, lastSyncAt: now };
  return changed ? draft.patch(nextLink) : { link: nextLink };
}

type TwoNames = Pick<Names, 'a' | 'b'>;
const namesIn = (book: SharedBook | null) => book?.items.find((i) => i.entry.kind === 'names')?.entry as Names | undefined;

/** The book with its letters as `names` has them. A pair made anew on the other phone can give the same two people each other's letter. */
export function lettered(book: SharedBook, names: TwoNames | undefined): SharedBook {
  const held = namesIn(book);
  const crossed = held && names && !sameName(held.a, names.a) && !sameName(held.b, names.b) && (sameName(held.a, names.b) || sameName(held.b, names.a));
  return crossed ? { me: otherOf(book.me), items: book.items.map((i) => ({ ...i, entry: swapEntry(i.entry) })) } : book;
}

/**
 * The book after a restore on a paired phone. This phone's own entries are newer than any backup's,
 * so they stay; entries only the backup has are added, and the sync that follows sends any the
 * server lacks. A backup from the other person's phone adds nothing.
 */
export function restoredBook(own: SharedBook, backup: SharedBook | undefined): SharedBook {
  if (!backup) return own;
  const other = lettered(backup, namesIn(own));
  if (other.me !== own.me) return own;
  const held = new Set(own.items.map((i) => i.entry.id));
  return { me: own.me, items: [...own.items, ...other.items.filter((i) => !held.has(i.entry.id)).map((i) => ({ entry: i.entry, seq: 0, rev: null }))] };
}

/**
 * Starts sharing on this phone. A book already here (from a backup, or an earlier pair) is kept, and
 * joins the new one. `names` is given by the phone that made the code, `joined` by the one that
 * entered it: the names it found there.
 */
export function pairPatch(stored: SharedState, link: Link, me: Who, names: TwoNames | null, now: number, joined?: TwoNames): SharedPatch {
  const state = stored.book ? { ...stored, book: lettered(stored.book, joined) } : stored;
  const draft = new Draft(state, me);
  // Another server's numbers mean nothing to this one.
  for (const item of [...draft.items.values()]) draft.set({ entry: item.entry, seq: 0, rev: names ? crypto.randomUUID() : item.rev });
  if (names) draft.set({ entry: { kind: 'names', id: NAMES_ID, ...names, createdAt: now, addedBy: me, deleted: false }, seq: 0, rev: crypto.randomUUID() });
  return draft.patch(link);
}

/** Checks every entry against this phone's expenses again, after a restore replaced them. */
export function refilePatch(state: SharedState): SharedPatch {
  if (!state.book) return {};
  const draft = new Draft(state, state.book.me);
  for (const item of [...draft.items.values()]) draft.set(item);
  return draft.patch(state.link ? { ...state.link, cursor: 0 } : undefined);
}
