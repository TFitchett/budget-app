import { balanceOf, liveEntries, otherOf, shareOf, type SharedBook, type Payoff, type SharedEntry, type SharedExpense, type Who } from '../core/shared';
import type { AppData } from '../core/types';
import type { Guard, Store } from '../store/store';
import { upsert, without } from '../ui/records';
import type { Written } from '../ui/useAppData';
import { editPatch, movePatch, pairPatch, pullPatch, shareId, type Link, type Pulled, type SharedPatch, type SharedState } from './book';

/** What the shared actions need from `useAppData`: the store, the write chain and memory. */
export interface SharedContext {
  store: Store;
  /** Queues a write. It tells the app's other open copies only when `news` says the result is worth re-reading. */
  serial: <T>(work: () => Promise<T>, options?: { news?: (result: T) => boolean; quiet?: boolean }) => Promise<T>;
  current: () => AppData;
  /** Puts what a write stored into memory. */
  adopt: (change: (d: AppData) => AppData, link?: Link | null) => void;
  link: () => Link | null;
  guard: () => Guard;
}

/** The entry had been deleted, on either phone, before the write ran. */
export class SharedGone extends Error {
  constructor() {
    super('That shared entry was deleted');
    this.name = 'SharedGone';
  }
}

export type NewShared = Pick<SharedExpense, 'totalCents' | 'aCents' | 'bCents' | 'paidBy' | 'date' | 'note'>;
export type NewPayoff = Pick<Payoff, 'amountCents' | 'from' | 'date' | 'note'>;

/**
 * The id of a payoff that clears the whole balance, made from the entries it clears. Two people who
 * each mark the same balance paid before their phones sync make one payoff, not two.
 */
async function clearingId(book: SharedBook): Promise<string> {
  const cleared = liveEntries(book).map((e) => (e.kind === 'expense' ? [e.id, e.aCents, e.bCents, e.paidBy] : [e.id, e.amountCents, e.from]).join()).sort().join(';');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleared)));
  return `paid-${[...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export interface SharedActions {
  /** The pairing and the book as the store holds them, once the writes in flight have finished. */
  stored(): Promise<{ link: Link | null; book: SharedBook | null }>;
  /** Starts sharing. `names` is given by the phone that made the code, `joined` by the one that entered it. */
  pair(link: Link, me: Who, names: { a: string; b: string } | null, joined?: { a: string; b: string }): Promise<void>;
  /** Forgets the code on this phone. Every expense stays. */
  unpair(): Promise<void>;
  setLink(changes: Partial<Pick<Link, 'notify' | 'hideDetails'>>): Promise<void>;
  addShared(input: NewShared, categoryId: string): Promise<Written<SharedEntry>>;
  /** Changes a shared expense on both phones. `categoryId` moves this phone's share only. */
  patchShared(id: string, changes: Partial<NewShared>, categoryId?: string): Promise<Written<SharedEntry>>;
  addPayoff(input: NewPayoff): Promise<Written<SharedEntry>>;
  patchPayoff(id: string, changes: Partial<NewPayoff>): Promise<Written<SharedEntry>>;
  removeEntry(id: string): Promise<Written<SharedEntry>>;
  /** Stores what a sync brought back. Does nothing when the phone was unpaired or paired anew meanwhile. */
  takeIn(code: string, pulled: Pulled[], sent: ReadonlyMap<string, string>, full: boolean): Promise<void>;
}

export function sharedActions({ store, serial, current, adopt, link, guard }: SharedContext): SharedActions {
  // Runs inside the chain.
  const update = async (change: (s: SharedState) => SharedPatch, g: Guard): Promise<SharedPatch> => {
    const patch = await store.updateShared(change, g);
    adopt((d) => ({
      ...d,
      ...(patch.book ? { shared: patch.book } : {}),
      categories: (patch.categories ?? []).reduce((list, c) => upsert(list, c), d.categories),
      expenses: (patch.dropExpenses ?? []).reduce((list, id) => without(list, id), (patch.putExpenses ?? []).reduce((list, e) => upsert(list, e), d.expenses)),
    }), patch.link);
    return patch;
  };
  const find = (id: string, kind: SharedEntry['kind'] | null): SharedEntry => {
    const entry = current().shared?.items.find((i) => i.entry.id === id)?.entry;
    if (!entry || entry.deleted || (kind && entry.kind !== kind)) throw new SharedGone();
    return entry;
  };
  const filedUnder = (id: string) => current().expenses.find((e) => e.id === shareId(id))?.categoryId;
  const me = (): Who => {
    const book = current().shared;
    if (!book) throw new Error('No shared book');
    return book.me;
  };
  /** Stores an edit of an entry this phone holds. Its Undo is one more edit, so it reaches the other phone too. */
  const edit = async (prev: SharedEntry, next: SharedEntry, categoryId?: string): Promise<Written<SharedEntry>> => {
    const g = guard();
    const was = filedUnder(prev.id);
    await update((s) => editPatch(s, next, { categoryId }), g);
    return { record: next, undo: () => serial(async () => { await update((s) => editPatch(s, { ...prev }, { categoryId: was }), g); }) };
  };
  const add = async (entry: SharedEntry, notice: 'added' | 'paid', categoryId?: string): Promise<Written<SharedEntry>> => {
    const g = guard();
    await update((s) => editPatch(s, entry, { categoryId, notice }), g);
    return { record: entry, undo: () => serial(async () => { await update((s) => editPatch(s, { ...entry, deleted: true }), g); }) };
  };

  return {
    stored: () => serial(async () => {
      const { data, link: held } = await store.load();
      return { link: held, book: data.shared ?? null };
    }, { news: () => false }),
    pair: (next, who, names, joined) => serial(async () => { await update((s) => pairPatch(s, next, who, names, Date.now(), joined), guard()); }),
    unpair: () => serial(async () => { await update(() => ({ link: null }), guard()); }),
    setLink: (changes) => serial(async () => { await update((s) => (s.link ? { link: { ...s.link, ...changes } } : {}), guard()); }),
    addShared: (input, categoryId) => serial(async () => {
      const category = current().categories.find((c) => c.id === categoryId)?.name;
      if (!category) throw new Error(`No category with id ${categoryId}`);
      return add({ ...input, kind: 'expense', id: crypto.randomUUID(), category, createdAt: Date.now(), addedBy: me(), deleted: false }, 'added', categoryId);
    }),
    patchShared: (id, changes, categoryId) => serial(async () => {
      const prev = find(id, 'expense') as SharedExpense;
      if (Object.keys(changes).length === 0) {
        const g = guard();
        const was = filedUnder(id);
        await update((s) => movePatch(s, id, categoryId), g);
        return { record: prev, undo: () => serial(async () => { await update((s) => movePatch(s, id, was), g); }) };
      }
      return edit(prev, { ...prev, ...changes }, categoryId);
    }),
    addPayoff: (input) => serial(async () => {
      const book = current().shared;
      const clears = !!book && input.amountCents === Math.abs(balanceOf(book));
      return add({ ...input, kind: 'payoff', id: clears ? await clearingId(book) : crypto.randomUUID(), createdAt: Date.now(), addedBy: me(), deleted: false }, 'paid');
    }),
    patchPayoff: (id, changes) => serial(async () => {
      const prev = find(id, 'payoff') as Payoff;
      return edit(prev, { ...prev, ...changes });
    }),
    removeEntry: (id) => serial(async () => {
      const prev = find(id, null);
      return edit(prev, { ...prev, deleted: true });
    }),
    takeIn: async (code, pulled, sent, full) => {
      await serial(
        () => update((s) => (s.link?.code === code && link()?.code === code ? pullPatch(s, pulled, sent, full, Date.now()) : {}), guard()),
        { news: (patch) => patch.book !== undefined, quiet: true },
      );
    },
  };
}

/** `who`'s share of an expense and the other person's, for the lines that name both. */
export const bothShares = (e: SharedExpense, who: Who) => ({ mine: shareOf(e, who), theirs: shareOf(e, otherOf(who)) });
