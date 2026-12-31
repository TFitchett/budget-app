import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Payoff, SharedExpense } from '../core/shared';
import type { Expense, Sweep } from '../core/types';
import { shareId, sharedIdOf } from '../shared/book';
import { releaseToast, type HeldToast } from './heldToast';
import { parseRoute, pushHash, readQuery, routeHref, routeWithQuery, useSheetQuery, type Route } from './router';

/** The sheets a link can show: add or edit an expense, add or edit a sweep, mark a payoff, edit a shared entry. */
export type SheetKind = 'add' | 'edit' | 'sweep' | 'sweep-edit' | 'payoff' | 'shared-edit';

/** The record under edit, with the kind of sheet that edits it. */
type Editing = { kind: 'edit'; record: Expense } | { kind: 'sweep-edit'; record: Sweep } | { kind: 'shared-edit'; record: SharedExpense | Payoff };

/** The kinds of record a row shows: an expense (History), a sweep (Savings) or a shared entry (Shared, and its share in History). */
export type RowKind = Editing['kind'];

/**
 * The screens each sheet shows on: the add-expense sheet anywhere (the tab bar's Add button), an
 * expense's edit sheet over History and Home, the sweep sheets over Savings. A link to a sheet on
 * any other screen closes as a dead link.
 */
const SCREENS: Record<SheetKind, readonly Route[] | 'any'> = {
  add: 'any', edit: ['history', 'home'], sweep: ['savings'], 'sweep-edit': ['savings'],
  payoff: ['shared'], 'shared-edit': ['shared', 'history', 'home'],
};
const showsOn = (kind: SheetKind, route: Route) => {
  const screens = SCREENS[kind];
  return screens === 'any' || screens.includes(route);
};

/** The attribute that marks a record's row, by record id: History's expense rows, Savings' sweep rows. */
const ROW_ATTRIBUTE: Record<RowKind, string> = { edit: 'data-entry', 'sweep-edit': 'data-sweep', 'shared-edit': 'data-shared' };

const heading = () => document.querySelector<HTMLElement>('main h1');

/**
 * True when a focus return may move focus: nothing holds it, the page itself does, the element
 * that held it has left the page (a closed sheet's button, a toast's Undo), or it is still inside a
 * sheet. Focus the person has already put somewhere else stays there.
 */
export function focusIsFree(): boolean {
  const at = document.activeElement;
  return !at || at === document.body || !at.isConnected || at.closest('.sheet') !== null;
}

/** Returns focus to `target`, unless the person has already moved it (see `focusIsFree`). */
function returnFocus(target: HTMLElement | null | undefined) {
  if (target && focusIsFree()) target.focus();
}

/** Puts focus on a record's row, or on the screen's heading when the row is not on screen, unless the person has moved focus since. */
export function focusRow(kind: RowKind, id: string | undefined) {
  const find = (attribute: string, value: string) => document.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(value)}"]`);
  const row = id ? find(ROW_ATTRIBUTE[kind], id) ?? (kind === 'shared-edit' ? find(ROW_ATTRIBUTE.edit, shareId(id)) : null) : null;
  returnFocus(row ?? heading());
}

function findEditing(sheet: string, id: string | null, expenses: Expense[], sweeps: Sweep[], shared: (SharedExpense | Payoff)[]): Editing | null {
  if (sheet === 'edit') {
    const record = expenses.find((e) => e.id === id);
    return record ? { kind: 'edit', record } : null;
  }
  if (sheet === 'sweep-edit') {
    const record = sweeps.find((s) => s.id === id);
    return record ? { kind: 'sweep-edit', record } : null;
  }
  if (sheet === 'shared-edit') {
    const record = shared.find((e) => e.id === id);
    return record ? { kind: 'shared-edit', record } : null;
  }
  return null;
}

/**
 * The sheets' place in the URL. `?sheet=add` shows the add-expense sheet, `?sheet=edit&id=<expense
 * id>` the expense edit sheet, `?sheet=sweep` the add-sweep sheet and `?sheet=sweep-edit&id=<sweep
 * id>` the sweep edit sheet, so the Android back button closes any of them. Opening pushes one
 * entry marked `{ sheet: true }`; closing pops a marked entry, so back never lands on a dead entry
 * and forward can reopen it cleanly. An unmarked sheet entry (a pasted link) is replaced instead,
 * so closing never leaves the app. A sheet link that cannot show (an edit link to a record that is
 * gone, or a sheet on a screen it does not belong to) closes the same way, showing nothing.
 *
 * An edit sheet opened by a tap waits until no write is in flight, so it opens on the record as the
 * pending writes leave it; the tapped row shows it is busy meanwhile, and a tap on another row
 * replaces the pending one. A sheet opened by forward or a link does not wait, so its save sends
 * only the fields the person changed (see `useSheetWrites`).
 */
export function useSheetRoute({ ready, expenses, sweeps, shared, settled, showToast, hideToast }: {
  /** False until data has loaded and setup is done; no sheet shows before then. */
  ready: boolean;
  expenses: Expense[];
  sweeps: Sweep[];
  /** The live entries of the shared book, whether or not this phone still has a pair. */
  shared: (SharedExpense | Payoff)[];
  /** Resolves once no write is in flight. */
  settled: () => Promise<void>;
  showToast: (text: string, undo?: () => void) => void;
  hideToast: () => void;
}) {
  const { route, sheet, id } = useSheetQuery();

  // The record under edit, as it stood when its sheet opened. It is held while the sheet shows, so
  // a delete cannot pull the sheet away before the sheet's own close runs.
  const editing = useRef<Editing | null>(null);
  if (!ready || (sheet !== 'edit' && sheet !== 'sweep-edit' && sheet !== 'shared-edit')) editing.current = null;
  else if (editing.current?.kind !== sheet || editing.current.record.id !== id) editing.current = findEditing(sheet, id, expenses, sweeps, shared);
  const found: SheetKind | null = !ready ? null : sheet === 'add' || sheet === 'sweep' || sheet === 'payoff' ? sheet : editing.current?.kind ?? null;
  const kind = found && showsOn(found, route) ? found : null;
  const dead = ready && sheet !== null && kind === null;

  // The buttons that open the add sheets: the tab bar's Add expense and Savings' Add sweep.
  const addButton = useRef<HTMLButtonElement>(null);
  const addSweepButton = useRef<HTMLButtonElement>(null);
  const payOffButton = useRef<HTMLButtonElement>(null);
  // A close in progress, as the count of hash changes when it began. Any later hash change (the
  // back it started, or a forward that reopened the sheet before "no sheet" ever rendered) ends it,
  // so a sheet on screen can always close.
  const hashChanges = useRef(0);
  const closing = useRef<number | null>(null);
  useEffect(() => {
    const onChange = () => { hashChanges.current += 1; };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  // Counts every time a sheet appears (a tap, forward, a reload), so a save that finishes after its
  // sheet was closed and another opened leaves the newer sheet alone.
  const opens = useRef(0);
  // The toast of the sheet's own write waits until the sheet has gone, so it never sits over the
  // keypad. A toast whose write finished under a newer sheet is held until that sheet closes.
  const pendingToast = useRef<HeldToast | null>(null);
  const heldToast = useRef<HeldToast | null>(null);

  // The row a tap is opening while writes finish, and a count that lets a later tap replace it.
  const [waiting, setWaiting] = useState<{ kind: RowKind; id: string } | null>(null);
  const taps = useRef(0);

  const open = (query: Record<string, string>) => {
    if (readQuery(location.hash).has('sheet')) return;
    hideToast();
    pushHash(routeWithQuery(route, query), { sheet: true });
  };
  /** Opens a record's edit sheet once no write is in flight, unless another tap or a screen change came first. */
  const openWhenSettled = async (rowKind: RowKind, recordId: string) => {
    const tap = ++taps.current;
    setWaiting({ kind: rowKind, id: recordId });
    await settled();
    if (tap !== taps.current) return;
    setWaiting(null);
    if (parseRoute(location.hash) === route) open({ sheet: rowKind, id: recordId });
  };
  const close = () => {
    if (closing.current === hashChanges.current || !readQuery(location.hash).has('sheet')) return;
    closing.current = hashChanges.current;
    if ((history.state as { sheet?: boolean } | null)?.sheet) history.back();
    else location.replace(routeHref(route));
  };

  useEffect(() => {
    if (dead) close();
  }, [dead]);
  // A screen change drops a tap still waiting to open a row there. A layout effect: run after paint,
  // it could land after the first tap on the new screen and drop that tap instead.
  useLayoutEffect(() => {
    taps.current += 1;
    setWaiting(null);
  }, [route]);

  // On close, focus returns where the sheet came from: the button that opened an add sheet, or the
  // edited record's row (the screen's heading when the row has left the list). Runs once the
  // screen behind is no longer inert. Then the sheet's own toast shows, or else one held under it.
  // A layout effect, in the render that removes the sheet, so it lands before the person's next
  // tap; and it never takes focus from an element the person has moved to (`focusIsFree`).
  const shown = useRef<{ kind: SheetKind; id?: string } | null>(null);
  const editingId = editing.current?.record.id;
  useLayoutEffect(() => {
    if (kind) {
      opens.current += 1;
      shown.current = { kind, id: editingId };
      // However the sheet came (a tap, forward, a link), no toast stays over it.
      hideToast();
      return;
    }
    const was = shown.current;
    shown.current = null;
    if (was?.kind === 'add') returnFocus(addButton.current);
    else if (was?.kind === 'sweep') returnFocus(addSweepButton.current ?? heading());
    else if (was?.kind === 'payoff') returnFocus(payOffButton.current ?? heading());
    else if (was) focusRow(was.kind, was.id);
    const next = pendingToast.current ?? heldToast.current;
    pendingToast.current = null;
    heldToast.current = null;
    if (next) {
      const toast = releaseToast(next);
      showToast(toast.text, toast.undo);
    }
  }, [kind, editingId]);

  const current = editing.current;
  return {
    kind,
    /** The expense under edit, as its sheet captured it, while the expense edit sheet shows. */
    expense: current?.kind === 'edit' ? current.record : null,
    /** The sweep under edit, as its sheet captured it, while the sweep edit sheet shows. */
    sweep: current?.kind === 'sweep-edit' ? current.record : null,
    /** The shared entry under edit, as its sheet captured it, while its edit sheet shows. */
    sharedEntry: current?.kind === 'shared-edit' ? current.record : null,
    /** The row whose edit sheet a tap is opening, while writes in flight finish. */
    waiting,
    addButton,
    addSweepButton,
    payOffButton,
    openAdd: () => open({ sheet: 'add' }),
    /** A row in History: this phone's share of a shared expense opens the shared one. */
    openEdit: (expenseId: string) => {
      const entryId = sharedIdOf(expenseId);
      return entryId && shared.some((e) => e.id === entryId) ? openWhenSettled('shared-edit', entryId) : openWhenSettled('edit', expenseId);
    },
    openShared: (entryId: string) => openWhenSettled('shared-edit', entryId),
    openPayoff: () => open({ sheet: 'payoff' }),
    openSweep: () => open({ sheet: 'sweep' }),
    openSweepEdit: (sweepId: string) => openWhenSettled('sweep-edit', sweepId),
    close,
    /**
     * Before and after a restore replaces every record: closes any open sheet, drops a row tap still
     * waiting to open one, and forgets every toast a sheet was holding back, so no Undo written
     * against the old records can show once the new ones are in.
     */
    discard: () => {
      pendingToast.current = null;
      heldToast.current = null;
      taps.current += 1;
      setWaiting(null);
      close();
    },
    /** The open count to pass back to `settle` once a write finishes. */
    opened: () => opens.current,
    /**
     * After a write: closes the sheet that started it, with the toast held until it has gone. When
     * that sheet has already closed and none is open, the toast shows now. When another sheet has
     * opened since, that sheet stays and the toast waits until it closes.
     */
    settle: (opened: number, toast: HeldToast) => {
      if (!readQuery(location.hash).has('sheet')) {
        // Shown as the write finishes, before any later write can land: the Undo is still exact.
        showToast(toast.text, toast.undo);
      } else if (opens.current === opened && shown.current) {
        pendingToast.current = toast;
        close();
      } else {
        // Another sheet is open, or one is appearing (its hash has changed, its effect has not run).
        heldToast.current = toast;
      }
    },
  };
}
