import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { setBucket as stampBucket } from '../core/budget';
import { addMonths, monthOf, toLocalDate } from '../core/dates';
import type { AppData, Category, Cents, Expense, LocalDate, Sweep } from '../core/types';
import { MissingCategory, StaleWrite, type Guard, type Store } from '../store/store';
import { sharedActions, type SharedActions } from '../shared/actions';
import type { Link } from '../shared/book';
import { nextColorIndex } from './categories';
import { upsert, without } from './records';
import { settingsActions, type SettingsActions } from './settingsActions';

export type Undo = () => Promise<void>;

/** A write's result: the record as the write left it (or, for a remove, as it was), and its Undo. */
export interface Written<T> { record: T; undo: Undo }

/** The fields an edit may change. */
export type ExpenseChanges = Partial<Omit<Expense, 'id' | 'createdAt'>>;
export type SweepChanges = Partial<Omit<Sweep, 'id' | 'createdAt'>>;

/** Why a patch or a remove wrote nothing: the record had already been deleted. */
export class RecordGone extends Error {
  constructor(readonly kind: 'expense' | 'sweep', readonly id: string) {
    super(`No ${kind} with id ${id}`);
    this.name = 'RecordGone';
  }
}

/** Every write the screens make. The bucket and category actions live in `settingsActions.ts`. */
export interface Actions extends SettingsActions {
  /** Everything the shared expenses write. See `shared/actions.ts`. */
  shared: SharedActions;
  completeSetup(bucketCents: Cents, categoryNames: string[]): Promise<void>;
  addExpense(input: { amountCents: Cents; categoryId: string; date: LocalDate; note: string }): Promise<Written<Expense>>;
  /**
   * Applies `changes` to the expense as it stands when the write runs, after every write queued
   * before it, so a field the person did not change keeps whatever an earlier write left there. Its
   * Undo puts back the expense as it was immediately before this patch. Rejects with `RecordGone`
   * when the expense no longer exists.
   */
  patchExpense(id: string, changes: ExpenseChanges): Promise<Written<Expense>>;
  /** Removes the expense as it stands when the write runs. Rejects with `RecordGone` when it is already gone. */
  removeExpense(id: string): Promise<Written<Expense>>;
  addSweep(input: { amountCents: Cents; date: LocalDate; note: string }): Promise<Written<Sweep>>;
  /** As `patchExpense`, for a sweep. */
  patchSweep(id: string, changes: SweepChanges): Promise<Written<Sweep>>;
  /** As `removeExpense`, for a sweep. */
  removeSweep(id: string): Promise<Written<Sweep>>;
  /**
   * Sets the last backup date to today. `builtFrom` is the generation the exported file was built
   * from: when a restore in another window has replaced the data since, nothing is marked (the
   * write is refused as stale), since the phone no longer holds what that file holds.
   */
  markBackedUp(builtFrom: string | null): Promise<void>;
  restore(data: AppData): Promise<void>;
  /** Resolves once no write is in flight: every write queued so far, and any queued meanwhile, has finished. Never rejects. */
  settled(): Promise<void>;
}

/**
 * Asks the browser, once, right after setup, to keep this app's storage when the phone runs low on
 * space. The answer is not awaited: nothing waits on it, and the Backup screen's storage line reads
 * the outcome. A refusal, or a browser without the call, changes nothing.
 */
function requestPersistentStorage() {
  try {
    const storage = navigator.storage as StorageManager | undefined;
    if (typeof storage?.persist === 'function') storage.persist().catch(() => undefined);
  } catch {
    // No Storage API: nothing to ask.
  }
}

/**
 * What another open copy of the app (or the store) told this copy, newest last. `changed`: another
 * copy wrote, and this copy has re-read the store. `restored`: another copy replaced everything
 * from a backup, and this copy has re-read it. `stale`: a write here was refused because a restore
 * elsewhere had replaced the data; nothing was written, and this copy has re-read the store.
 * `taken`: this copy's first-run setup was refused because another copy had set up first; this copy
 * has re-read the store and now holds that setup.
 */
export interface OutsideChange { kind: 'changed' | 'restored' | 'stale' | 'taken'; seq: number }

/** Today's local date, read through `new Date()` so a fixed test clock applies. */
function readToday(): LocalDate {
  return toLocalDate(new Date());
}

/**
 * All app data in memory, plus actions that write through the store first and then update
 * memory. A failed write throws and leaves memory unchanged. Used once, in `App`.
 */
export function useAppData(store: Store): {
  data: AppData | null;
  today: LocalDate;
  actions: Actions;
  loadFailed: boolean;
  /** The generation `data` belongs to, rendered with it: an export passes it back to `markBackedUp`. */
  generation: string | null;
  /** This phone's pairing, or null while it shares with no one. */
  link: Link | null;
  /** The latest change from outside this copy, once this copy has re-read the store; null until one. */
  outside: OutsideChange | null;
} {
  const [data, setData] = useState<AppData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [today, setToday] = useState<LocalDate>(readToday);
  const [outside, setOutside] = useState<OutsideChange | null>(null);
  // Actions read the latest values through refs, so two actions in a row never see stale data.
  const dataRef = useRef<AppData | null>(null);
  const linkRef = useRef<Link | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const setLinkBoth = (next: Link | null) => {
    linkRef.current = next;
    setLink(next);
  };
  const todayRef = useRef<LocalDate>(today);
  todayRef.current = today;
  // The generation of the data in memory; every write passes it to the store as its guard.
  const generationRef = useRef<string | null>(null);
  const [generation, setGeneration] = useState<string | null>(null);
  const setGenerationBoth = (g: string | null) => {
    generationRef.current = g;
    setGeneration(g);
  };
  // One count for every outside change, so the shell sees each one, even two of a kind in a row.
  const outsideSeq = useRef(0);
  const tell = (kind: OutsideChange['kind']) => {
    outsideSeq.current += 1;
    setOutside({ kind, seq: outsideSeq.current });
  };

  // The month rolls over at local midnight while the app stays open, and when it comes back to
  // the foreground or out of the back-forward cache on a later day.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 50);
    };
    const refresh = () => {
      setToday(readToday());
      arm();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    arm();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);

  const { actions, channel, reload } = useMemo(() => {
    // Every action runs on one promise chain, so writes reach the store and memory in call order
    // and a restore waits for writes already in flight. A rejection reaches its own caller only;
    // the chain carries on for the next action.
    let tail: Promise<unknown> = Promise.resolve();
    const queue = <T>(work: () => Promise<T>): Promise<T> => {
      const run = tail.then(work);
      tail = run.catch(() => undefined);
      return run;
    };

    /** Reads everything from the store into memory, on the chain, so it lands between writes. */
    const read = async () => {
      const { data: loaded, generation, link: stored } = await store.load();
      setGenerationBoth(generation);
      setLinkBoth(stored);
      dataRef.current = loaded;
      setData(loaded);
    };
    const reload = () => queue(read);

    // Two open copies of the app (the installed app and a browser tab, on the Pixel) share one
    // store. After each write this copy commits, it tells the others: `restored` after a restore,
    // `changed` after any other write. They re-read the store; a copy never hears its own message.
    // Without BroadcastChannel nothing is sent or heard, and the generation guard still holds.
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('budget-app') : null;
    /**
     * Queues a write. `message` is what the other copies hear once it commits. `onStale` is what the
     * shell is told when the store refuses it as stale: `stale` by default (the shell says the
     * change was not saved); the export mark passes `restored`, since its caller says what happened.
     * `news`, given the result, says whether the other copies need to hear of it at all.
     */
    const serial = <T>(
      work: () => Promise<T>,
      { message = 'changed', onStale = 'stale', news }: { message?: 'changed' | 'restored'; onStale?: OutsideChange['kind']; news?: (result: T) => boolean } = {},
    ): Promise<T> => queue(async () => {
      try {
        const result = await work();
        if (!news || news(result)) channel?.postMessage(message);
        return result;
      } catch (error) {
        // The store refused the write: a restore elsewhere replaced the data, or a category is gone.
        // Re-read the store (queued behind this write), then say so. The caller still gets the error.
        if (error instanceof StaleWrite) void reload().then(() => tell(onStale), () => undefined);
        else if (error instanceof MissingCategory) void reload().catch(() => undefined);
        throw error;
      }
    });
    const guard = (): Guard => ({ generation: generationRef.current });

    const current = (): AppData => {
      if (!dataRef.current) throw new Error('App data is not loaded yet');
      return dataRef.current;
    };
    const commit = (next: AppData) => {
      dataRef.current = next;
      setData(next);
    };
    const edit = (change: (d: AppData) => AppData) => commit(change(current()));

    // These run inside the chain; they never call serial themselves. Each takes the guard of the
    // write it belongs to: a write reads it when it runs, and its Undo reuses that one, so an Undo
    // made before a restore elsewhere is refused after it, never checked against the new data.
    const putExpense = async (e: Expense, g: Guard) => {
      await store.putExpense(e, g);
      edit((d) => ({ ...d, expenses: upsert(d.expenses, e) }));
    };
    const dropExpense = async (id: string, g: Guard) => {
      await store.deleteExpense(id, g);
      edit((d) => ({ ...d, expenses: without(d.expenses, id) }));
    };
    const putSweep = async (s: Sweep, g: Guard) => {
      await store.putSweep(s, g);
      edit((d) => ({ ...d, sweeps: upsert(d.sweeps, s) }));
    };
    const dropSweep = async (id: string, g: Guard) => {
      await store.deleteSweep(id, g);
      edit((d) => ({ ...d, sweeps: without(d.sweeps, id) }));
    };
    const findOrGone = <T extends { id: string }>(list: T[], id: string, kind: RecordGone['kind']): T => {
      const found = list.find((x) => x.id === id);
      if (!found) throw new RecordGone(kind, id);
      return found;
    };

    const actions: Actions = {
      completeSetup: (bucketCents, categoryNames) => serial(async () => {
        // A second call (a double tap, a retry after success) finds setup done and writes nothing.
        if (current().settings.setupDone) return;
        // Each takes the least-used color, so a ninth reuses a color only when all eight are taken.
        const categories: Category[] = [];
        for (const [order, name] of categoryNames.entries()) {
          categories.push({ id: crypto.randomUUID(), name, colorIndex: nextColorIndex(categories), order, archived: false });
        }
        // Stamp the month before setup: a month with no change at or before it falls back to the
        // earliest change, so a stamp on the setup month would let its first edit rewrite history.
        const bucketChanges = stampBucket([], addMonths(monthOf(todayRef.current), -1), bucketCents);
        const settings = { ...current().settings, bucketChanges, setupDone: true };
        // One transaction for categories and settings: a failed write leaves nothing behind, so a
        // retry cannot add a second set. Safe to replace everything, since nothing exists before setup.
        const fresh: AppData = { expenses: [], sweeps: [], categories, settings };
        // Guarded with no generation: it writes only into a store never set up. Another copy that
        // set up first wins; this one takes that setup, and the shell says so.
        try {
          setGenerationBoth(await store.replaceAll(fresh, { generation: null }));
        } catch (error) {
          if (!(error instanceof StaleWrite)) throw error;
          void reload().then(() => tell('taken'), () => undefined);
          return;
        }
        commit(fresh);
        requestPersistentStorage();
      }),

      addExpense: (input) => serial(async () => {
        const g = guard();
        const expense: Expense = { ...input, id: crypto.randomUUID(), createdAt: Date.now() };
        await putExpense(expense, g);
        return { record: expense, undo: () => serial(() => dropExpense(expense.id, g)) };
      }),
      patchExpense: (id, changes) => serial(async () => {
        const g = guard();
        const prev = findOrGone(current().expenses, id, 'expense');
        const next: Expense = { ...prev, ...changes, id, createdAt: prev.createdAt };
        await putExpense(next, g);
        return { record: next, undo: () => serial(() => putExpense(prev, g)) };
      }),
      removeExpense: (id) => serial(async () => {
        const g = guard();
        const prev = findOrGone(current().expenses, id, 'expense');
        await dropExpense(id, g);
        return { record: prev, undo: () => serial(() => putExpense(prev, g)) };
      }),

      addSweep: (input) => serial(async () => {
        const g = guard();
        const sweep: Sweep = { ...input, id: crypto.randomUUID(), createdAt: Date.now() };
        await putSweep(sweep, g);
        return { record: sweep, undo: () => serial(() => dropSweep(sweep.id, g)) };
      }),
      patchSweep: (id, changes) => serial(async () => {
        const g = guard();
        const prev = findOrGone(current().sweeps, id, 'sweep');
        const next: Sweep = { ...prev, ...changes, id, createdAt: prev.createdAt };
        await putSweep(next, g);
        return { record: next, undo: () => serial(() => putSweep(prev, g)) };
      }),
      removeSweep: (id) => serial(async () => {
        const g = guard();
        const prev = findOrGone(current().sweeps, id, 'sweep');
        await dropSweep(id, g);
        return { record: prev, undo: () => serial(() => putSweep(prev, g)) };
      }),

      ...settingsActions({ store, serial, current, edit, today: () => todayRef.current, guard }),
      shared: sharedActions({
        store,
        // A sync refused because of a restore elsewhere lost nothing the person typed.
        serial: (work, options) => serial(work, { news: options?.news, onStale: options?.quiet ? 'restored' : 'stale' }),
        current,
        adopt: (change, next) => {
          edit(change);
          if (next !== undefined) setLinkBoth(next);
        },
        link: () => linkRef.current,
        guard,
      }),
      markBackedUp: (builtFrom) => serial(async () => {
        // Only the date changes, on the settings as stored: a bucket set in another window stays.
        const settings = await store.updateSettings((stored) => ({ ...stored, lastBackupAt: todayRef.current }), { generation: builtFrom });
        edit((d) => ({ ...d, settings }));
      }, { onStale: 'restored' }),
      restore: (next) => serial(async () => {
        setGenerationBoth(await store.replaceAll(next));
        commit(next);
        // Read back: a paired phone keeps its pairing and its own shared book. The restore itself has
        // landed, so a failed read is not a failed restore.
        await read().catch(() => undefined);
      }, { message: 'restored' }),

      settled: async () => {
        // The tail never rejects. A write queued while this waits moves the tail on, so wait again.
        let seen: Promise<unknown>;
        do {
          seen = tail;
          await seen;
        } while (seen !== tail);
      },
    };
    return { actions, channel, reload };
  }, [store]);

  // The first read goes on the chain too, so a reload asked for by another copy lands after it.
  useEffect(() => {
    let live = true;
    reload().catch(() => {
      if (live) setLoadFailed(true);
    });
    return () => { live = false; };
  }, [reload]);

  // Another copy wrote: re-read the store once the writes in flight here have finished, then tell
  // the shell which kind of write it was (see `outside`). A copy in the background waits until it is
  // shown: Android can pause it part way through a read, and the transaction it leaves open would
  // hold up every write in the copy on screen until it runs again.
  useEffect(() => {
    if (!channel) return;
    let missed: 'restored' | 'changed' | null = null;
    const catchUp = () => {
      if (!missed || document.visibilityState === 'hidden') return;
      const kind = missed;
      missed = null;
      void reload().then(() => tell(kind), () => undefined);
    };
    channel.onmessage = (event: MessageEvent) => {
      // A restore is the bigger news: a later change does not hide it.
      if (event.data === 'restored' || !missed) missed = event.data === 'restored' ? 'restored' : 'changed';
      catchUp();
    };
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('pageshow', catchUp);
    return () => {
      document.removeEventListener('visibilitychange', catchUp);
      window.removeEventListener('pageshow', catchUp);
      channel.close();
    };
  }, [channel, reload]);

  return { data, generation, link, today, actions, loadFailed, outside };
}
