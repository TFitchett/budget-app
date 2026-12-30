import { setBucket as stampBucket } from '../core/budget';
import { monthOf } from '../core/dates';
import type { AppData, BucketChange, Category, Cents, LocalDate } from '../core/types';
import type { Guard, Store } from '../store/store';
import { addCategory, archiveCategory, moveCategory, renameCategory, restoreCategory } from './categories';
import { upsert } from './records';
import type { Undo } from './useAppData';

/** What a group of actions needs from `useAppData`: the store, the write chain and memory. */
export interface WriteContext {
  store: Store;
  /** Queues work on the one write chain. Work that runs inside it never calls `serial` itself. */
  serial: <T>(work: () => Promise<T>) => Promise<T>;
  /** The data as the writes before this one left it. Call it inside the chain. */
  current: () => AppData;
  edit: (change: (d: AppData) => AppData) => void;
  today: () => LocalDate;
  /** The generation this copy last read: every write passes it, so a write from before a restore elsewhere is refused. */
  guard: () => Guard;
}

/** An Undo that resolves true when it changed something and false when there was nothing to put back. */
export type CategoryUndo = () => Promise<boolean>;

/**
 * The Settings and Categories actions. Each takes an intent and resolves it inside the write chain,
 * against the data as the earlier writes left it, so a change queued behind a slow one builds on
 * it. A refused category change rejects with a `CategoryRefusal`.
 */
export interface SettingsActions {
  /**
   * Sets the bucket from the current month on. Its Undo puts the bucket changes back as they were
   * before this edit, and refuses (rejects, writing nothing) once another edit has changed them since.
   */
  setBucket(amountCents: Cents): Promise<Undo>;
  addCategory(name: string): Promise<void>;
  renameCategory(id: string, name: string): Promise<void>;
  moveCategory(id: string, step: -1 | 1): Promise<void>;
  /** Its Undo puts the category back where it was among the active ones, if it is still archived. */
  archiveCategory(id: string): Promise<CategoryUndo>;
  /** Refuses (`name-taken`) when an active category has its name. */
  restoreCategory(id: string): Promise<void>;
}

const sameChanges = (a: BucketChange[], b: BucketChange[]) =>
  a.length === b.length && a.every((c, i) => c.month === b[i]?.month && c.amountCents === b[i]?.amountCents);

export function settingsActions({ store, serial, current, edit, today, guard }: WriteContext): SettingsActions {
  // These run inside the chain.
  // Each write reads the guard once, when it runs; an Undo reuses its write's guard, so an Undo made
  // before a restore in another window is refused after it.
  const putCategories = async (changed: Category[], g: Guard): Promise<boolean> => {
    if (changed.length === 0) return false;
    // The store keeps categories it is not given (they archive, never delete), so memory does too.
    await store.putCategories(changed, g);
    edit((d) => ({ ...d, categories: changed.reduce((list, c) => upsert(list, c), d.categories) }));
    return true;
  };
  /**
   * Applies `change` to the bucket changes as the store holds them, in one transaction, so a write
   * from another open copy in between is kept. Resolves with the list it replaced and the one it wrote.
   */
  const updateBucketChanges = async (change: (stored: BucketChange[]) => BucketChange[], g: Guard) => {
    let before: BucketChange[] = [];
    const settings = await store.updateSettings((stored) => {
      before = stored.bucketChanges;
      return { ...stored, bucketChanges: change(stored.bucketChanges) };
    }, g);
    edit((d) => ({ ...d, settings }));
    return { before, after: settings.bucketChanges };
  };
  /** Queues a category change, computed from the list as the chain finds it. */
  const change = (work: (list: Category[]) => Category[]) => serial(async () => {
    await putCategories(work(current().categories), guard());
  });

  return {
    setBucket: (amountCents) => serial(async () => {
      const g = guard();
      const month = monthOf(today());
      const { before, after } = await updateBucketChanges((stored) => stampBucket(stored, month, amountCents), g);
      return () => serial(async () => {
        // Another edit landed since, here or in another open copy: putting `before` back would undo
        // that one too. Checked against the stored list, inside the same transaction as the write.
        await updateBucketChanges((stored) => {
          if (!sameChanges(stored, after)) throw new Error('The bucket changed since this edit');
          return before;
        }, g);
      });
    }),
    addCategory: (name) => change((list) => addCategory(list, name, crypto.randomUUID())),
    renameCategory: (id, name) => change((list) => renameCategory(list, id, name)),
    moveCategory: (id, step) => change((list) => moveCategory(list, id, step)),
    archiveCategory: (id) => serial(async () => {
      const g = guard();
      const { changed, position } = archiveCategory(current().categories, id);
      await putCategories(changed, g);
      return () => serial(() => putCategories(position === -1 ? [] : restoreCategory(current().categories, id, position), g));
    }),
    restoreCategory: (id) => change((list) => restoreCategory(list, id)),
  };
}
