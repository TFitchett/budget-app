import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { balanceOf, liveEntries, namesOf, otherOf } from '../core/shared';
import type { BackupFile } from '../core/types';
import { shareId } from '../shared/book';
import { refreshPush } from '../shared/push';
import { useSync } from '../shared/useSync';
import { paidLine } from '../shared/words';
import type { Store } from '../store/store';
import { EntrySheet } from './components/EntrySheet';
import { PayoffSheet } from './components/PayoffSheet';
import { SweepSheet } from './components/SweepSheet';
import { TabBar } from './components/TabBar';
import { REPLACED_ELSEWHERE, SAVE_FAILED, SETUP_TAKEN, Toast, type Attempt, type ToastMessage } from './components/Toast';
import { UpdateBanner } from './components/UpdateBanner';
import { StaleWrite } from '../store/store';
import { routeHref, useRoute } from './router';
import { Backup } from './screens/Backup';
import { Categories } from './screens/Categories';
import { FirstRun } from './screens/FirstRun';
import { History } from './screens/History';
import { Home } from './screens/Home';
import { Savings } from './screens/Savings';
import { Settings } from './screens/Settings';
import { Shared } from './screens/Shared';
import { Sharing } from './screens/Sharing';
import { restoredData } from './restore';
import { setSheetOpen, waitBeforeReload } from './update';
import { useAppData } from './useAppData';
import { useSheetRoute } from './useSheetRoute';
import { toDraft, toFields, useSheetWrites } from './useSheetWrites';
import { useViewedMonth } from './useViewedMonth';

/** Shown when storage cannot be opened or read: without it the app cannot keep anything. */
export function StorageProblem() {
  return (
    <main class="screen problem">
      <h1>Storage is not available</h1>
      <p class="help">
        The app keeps your budget in this browser's site storage, and the browser did not allow it.
        Close the app and open it again. If this keeps happening, check that site data is allowed for this app.
      </p>
    </main>
  );
}

export function App({ store }: { store: Store }) {
  const { data, generation, link, today, actions, loadFailed, outside } = useAppData(store);
  const route = useRoute();
  const setupDone = data?.settings.setupDone ?? false;
  const viewed = useViewedMonth(today, data?.expenses ?? []);

  // A reload onto a new version of the app waits for this copy's writes in flight.
  useEffect(() => waitBeforeReload(actions.settled), [actions]);

  // After Start and on every route change, move focus to the new screen's h1 and scroll to the
  // top, so a screen reader lands on the new screen. A plain app start leaves focus alone. Opening
  // or closing a sheet changes only the hash's query, not the route, so it never runs this. It runs
  // as a layout effect, in the same task as the render: a passive effect ran after paint, so a tap
  // into a field on the new screen (Settings' bucket) could land first and lose its focus and text.
  const doneAtLoad = useRef<boolean | null>(null);
  if (data && doneAtLoad.current === null) doneAtLoad.current = data.settings.setupDone;
  const shellShown = useRef(false);
  useLayoutEffect(() => {
    if (!setupDone) return;
    if (!shellShown.current) {
      shellShown.current = true;
      if (doneAtLoad.current) return;
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [route, setupDone]);

  // True from the tap on Replace everything until the restore has finished or failed.
  const [restoring, setRestoring] = useState(false);
  const restoringNow = useRef(false);

  // Toasts: one at a time; a new one replaces the one on screen. None shows while a restore runs:
  // a write that finished just before it would offer an Undo written against the old records. This
  // is a second layer: the inert shell already keeps that Undo from being tapped, and
  // `discard`/`hideToast` after the restore clear it. See the comment in `restoreBackup`.
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeq = useRef(0);
  const showToast = useCallback((text: string, undo?: () => void) => {
    if (restoringNow.current) return;
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, undo });
  }, []);
  const hideToast = useCallback(() => setToast(null), []);
  const dismissToast = useCallback((id: number) => setToast((t) => (t && t.id === id ? null : t)), []);

  /**
   * Runs an action for any screen. On a failed write it shows `failure` (by default `Could not
   * save. Try again.`) and resolves `ok: false`, so the caller keeps what the person typed. A caller
   * that reports the failure itself passes `silent`. A write refused as stale shows nothing here: the
   * shell says why once this copy has re-read the store (see `outside`).
   */
  const attempt = useCallback<Attempt>(async (work, options) => {
    try {
      return { ok: true as const, value: await work() };
    } catch (error) {
      if (!options?.silent && !(error instanceof StaleWrite)) showToast(options?.failure ?? SAVE_FAILED);
      return { ok: false as const };
    }
  }, [showToast]);

  // The Shared tab shows only while this phone has a pair. After it stops sharing, History still opens a
  // shared expense as one, so a change made meanwhile is in the book when the phone joins again.
  const held = data?.shared ?? null;
  const book = link ? held : null;
  const sync = useSync({ link, book, actions: actions.shared });
  const entries = useMemo(() => (held ? liveEntries(held) : []), [held]);
  const people = held ? { me: held.me, meName: namesOf(held).me, otherName: namesOf(held).other } : null;
  const code = link?.code;
  useEffect(() => { if (link) void refreshPush(link); }, [code]);

  const sheet = useSheetRoute({
    ready: setupDone, expenses: data?.expenses ?? [], sweeps: data?.sweeps ?? [], shared: entries, settled: actions.settled, showToast, hideToast,
  });
  const writes = useSheetWrites({ data, today, actions, sheet, attempt });
  // A reload onto a new version, asked for in another copy, waits while a sheet here is open.
  useEffect(() => setSheetOpen(sheet.kind !== null), [sheet.kind]);
  // A tap on a notification while the app is open. A sheet with something typed in it stays.
  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'open-shared' && latest.current.sheet.kind === null) location.hash = routeHref('shared');
    };
    worker?.addEventListener('message', onMessage);
    return () => worker?.removeEventListener('message', onMessage);
  }, []);
  const busyRow = (kind: 'edit' | 'sweep-edit' | 'shared-edit') => (sheet.waiting?.kind === kind ? sheet.waiting.id : undefined);

  // Read when a restore finishes, not when it starts.
  const latest = useRef({ sheet, viewed });
  latest.current = { sheet, viewed };

  /**
   * Replaces everything with a checked backup. The whole app is inert meanwhile, so no tap can open
   * a sheet or run an Undo. It waits for writes in flight, then closes any sheet and clears every
   * toast, shown or held back, before the one transaction runs; it clears them again afterwards for
   * any write that finished during the wait. Resolves false when the write fails, with memory and
   * IndexedDB as they were.
   */
  const restoreBackup = useCallback(async (backup: BackupFile): Promise<boolean> => {
    restoringNow.current = true;
    setRestoring(true);
    let ok = false;
    try {
      // Two second layers guard against a write from before the restore landing after it: this
      // wait (the restore is queued on the same chain anyway, so it would wait regardless) and the
      // toast suppression in `showToast` (the inert shell already blocks a stale Undo). Neither
      // fails a test when removed alone; removing both fails "a save still in flight when a
      // restore starts lands before it, and nothing from before the restore lands after it" in
      // e2e/backup.spec.ts. Both stay.
      await actions.settled();
      latest.current.sheet.discard();
      hideToast();
      await actions.restore(restoredData(backup));
      ok = true;
    } catch {
      ok = false;
    } finally {
      latest.current.sheet.discard();
      hideToast();
      restoringNow.current = false;
      setRestoring(false);
    }
    if (ok) {
      const { viewed: now } = latest.current;
      now.goTo(now.current);
      showToast('Backup restored');
    }
    return ok;
  }, [actions, hideToast, showToast]);

  // Something outside this copy changed the store, and this copy has re-read it. Nothing else resets.
  // - `changed` (another copy saved): an open sheet stays as it is, since its save sends only the
  //   fields the person changed and handles a record deleted meanwhile; a showing toast loses its
  //   Undo, which could put back a record over the other copy's change.
  // - `restored` (another copy replaced everything): any open sheet and any toast, shown or held
  //   back, were written against the old records, so they go, as after a restore here.
  // - `stale` (a write here was refused because of such a restore): the same, and the toast says so.
  // - `taken` (this copy's setup was refused because another copy set up first): the same, and the
  //   toast says this copy now shows that setup.
  useEffect(() => {
    if (!outside) return;
    if (outside.kind === 'changed') {
      setToast((t) => (t?.undo ? { ...t, undo: undefined } : t));
      return;
    }
    latest.current.sheet.discard();
    hideToast();
    if (outside.kind === 'stale') showToast(REPLACED_ELSEWHERE);
    if (outside.kind === 'taken') showToast(SETUP_TAKEN);
  }, [outside]);

  if (loadFailed) return <StorageProblem />;
  if (!data) return <main class="screen" aria-busy="true" />;
  if (!data.settings.setupDone) return <><UpdateBanner /><FirstRun actions={actions} /></>;

  const historyBusy = busyRow('edit') ?? (sheet.waiting?.kind === 'shared-edit' ? shareId(sheet.waiting.id) : undefined);
  const editing = sheet.kind === 'shared-edit' ? sheet.sharedEntry : null;
  const balance = book ? balanceOf(book) : 0;
  const month = { month: viewed.month, current: viewed.current, last: viewed.last, onMonth: viewed.goTo };
  return (
    <>
      {/* While a sheet is open, everything behind it is inert: no focus, no taps, no reading. So is
          everything while a restore runs, the update banner included. */}
      <div inert={sheet.kind !== null || restoring}>
        <UpdateBanner />
        {route === 'home' ? (
          <Home data={data} today={today} {...month} />
        ) : route === 'history' ? (
          <History data={data} today={today} {...month} onOpen={sheet.openEdit} busy={historyBusy} />
        ) : route === 'savings' ? (
          <Savings data={data} today={today} onAdd={sheet.openSweep} onOpen={sheet.openSweepEdit} busy={busyRow('sweep-edit')} addRef={sheet.addSweepButton} />
        ) : route === 'settings' ? (
          <Settings data={data} book={book} today={today} actions={actions} attempt={attempt} showToast={showToast} />
        ) : route === 'categories' ? (
          <Categories data={data} actions={actions} attempt={attempt} showToast={showToast} />
        ) : route === 'shared' && book && link ? (
          <Shared
            book={book}
            link={link}
            today={today}
            problem={sync.problem}
            syncing={sync.syncing}
            onSync={() => void sync.syncNow()}
            onPayOff={sheet.openPayoff}
            onOpen={sheet.openShared}
            busy={busyRow('shared-edit')}
            payRef={sheet.payOffButton}
          />
        ) : route === 'shared' || route === 'sharing' ? (
          <Sharing book={data.shared ?? null} link={link} actions={actions} attempt={attempt} showToast={showToast} />
        ) : (
          <Backup data={data} generation={generation} today={today} actions={actions} showToast={showToast} onRestore={restoreBackup} />
        )}
        <TabBar route={route} shared={!!book} onAdd={sheet.openAdd} addRef={sheet.addButton} />
      </div>
      {sheet.kind === 'add' && (
        <EntrySheet mode="add" categories={data.categories} today={today} people={book ? people : null} startShared={route === 'shared'} onSave={writes.saveNew} onClose={sheet.close} />
      )}
      {sheet.kind === 'edit' && sheet.expense && (
        <EntrySheet
          key={sheet.expense.id}
          mode="edit"
          categories={data.categories}
          today={today}
          initial={toDraft(sheet.expense)}
          onSave={writes.saveEdit}
          onDelete={writes.deleteEditing}
          onClose={sheet.close}
        />
      )}
      {editing?.kind === 'expense' && (
        <EntrySheet
          key={editing.id}
          mode="edit"
          categories={data.categories}
          today={today}
          people={people}
          shared={editing}
          initial={{
            amountCents: editing.totalCents, date: editing.date, note: editing.note,
            categoryId: data.expenses.find((e) => e.id === shareId(editing.id))?.categoryId ?? '',
          }}
          onSave={writes.saveShared}
          onDelete={writes.deleteShared}
          onClose={sheet.close}
        />
      )}
      {editing?.kind === 'payoff' && book && (
        <PayoffSheet
          key={editing.id}
          today={today}
          initial={{ amountCents: editing.amountCents, date: editing.date, note: editing.note }}
          line={paidLine(book, editing)}
          onSave={writes.savePayoffEdit}
          onDelete={writes.deleteShared}
          onClose={sheet.close}
        />
      )}
      {sheet.kind === 'payoff' && book && (
        <PayoffSheet
          today={today}
          initial={{ amountCents: Math.abs(balance), date: today, note: '' }}
          limitCents={Math.abs(balance)}
          line={paidLine(book, { kind: 'payoff', from: balance > 0 ? otherOf(book.me) : book.me, id: '', amountCents: 0, date: today, note: '', createdAt: 0, addedBy: book.me, deleted: false })}
          onSave={writes.savePayoff}
          onClose={sheet.close}
        />
      )}
      {sheet.kind === 'sweep' && (
        <SweepSheet mode="add" today={today} onSave={writes.saveSweep} onClose={sheet.close} />
      )}
      {sheet.kind === 'sweep-edit' && sheet.sweep && (
        <SweepSheet
          key={sheet.sweep.id}
          mode="edit"
          today={today}
          initial={toFields(sheet.sweep)}
          onSave={writes.saveSweepEdit}
          onDelete={writes.deleteSweep}
          onClose={sheet.close}
        />
      )}
      <Toast toast={toast} onDone={dismissToast} />
    </>
  );
}
