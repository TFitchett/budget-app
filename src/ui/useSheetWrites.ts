import { useLayoutEffect, useRef } from 'preact/hooks';
import type { AppData, Expense, LocalDate, Sweep } from '../core/types';
import type { AmountFields, SaveResult } from './components/AmountSheet';
import type { EntryDraft } from './components/EntrySheet';
import { REPLACED_ELSEWHERE, UNDO_FAILED, type Attempt } from './components/Toast';
import { MissingCategory, StaleWrite } from '../store/store';
import { deletedMessage, savedMessage, sweepDeletedMessage, sweepSavedMessage, sweepUpdatedMessage, updatedMessage } from './format';
import { RecordGone, type Actions, type Undo, type Written } from './useAppData';
import { focusRow, type RowKind, type useSheetRoute } from './useSheetRoute';

export const ENTRY_GONE = 'That expense was deleted.';
export const SWEEP_GONE = 'That sweep was deleted.';
/** The sheet's line when its category left the store (another window) before the save landed. */
export const CATEGORY_GONE = 'That category was removed in another window. Pick another.';

export const toDraft = (e: Expense): EntryDraft => ({ amountCents: e.amountCents, categoryId: e.categoryId, date: e.date, note: e.note });
export const toFields = (s: Sweep): AmountFields => ({ amountCents: s.amountCents, date: s.date, note: s.note });

/** The fields of `draft` that differ from `initial`: what the person changed in the sheet. */
export function changedFields<T extends object>(initial: T, draft: T): Partial<T> {
  const changes: Partial<T> = {};
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (draft[key] !== initial[key]) changes[key] = draft[key];
  }
  return changes;
}

type Sheet = ReturnType<typeof useSheetRoute>;
type RowTarget = { kind: RowKind; id?: string };
/** What a finished write reports: its toast, the row its Undo returns focus to, and the write's result. */
interface Done<T> { written: Written<T>; text: string; row: RowTarget; list: 'expenses' | 'sweeps'; removed?: boolean }

/**
 * The sheets' writes: add, edit and delete, for expenses and sweeps. Each runs on the write chain.
 * An edit sends only the fields the person changed from the values the sheet opened with, and the
 * chain applies them to the record as the writes before it left it, so a sheet opened on a stale
 * record (by forward, or a link, while a save was in flight) never writes back a value it did not
 * change. A failed write resolves false and the sheet shows its failure line; a record deleted
 * meanwhile closes the sheet with a toast that says so. Undo returns focus to the row it changed.
 */
export function useSheetWrites({ data, today, actions, sheet, attempt }: {
  data: AppData | null;
  today: LocalDate;
  actions: Actions;
  sheet: Sheet;
  attempt: Attempt;
}) {
  // Read at toast time, not render time: a held toast asks whether its record has changed since.
  const latest = useRef(data);
  latest.current = data;
  const categoryName = (id: string) => latest.current?.categories.find((c) => c.id === id)?.name ?? 'a category';

  // Undo's button leaves with its toast, which would drop focus to the page. Once the Undo's write
  // has rendered, focus goes to the row it restored or reverted, or to the screen's heading when
  // that row is not on screen (another month, another screen, or an added record taken back).
  // A layout effect, so it lands before the next tap; focusRow leaves focus the person has moved.
  const undoFocus = useRef<RowTarget | null>(null);
  useLayoutEffect(() => {
    const target = undoFocus.current;
    undoFocus.current = null;
    if (target) focusRow(target.kind, target.id);
  }, [data]);
  const undoing = (undo: Undo, target: RowTarget) => () => {
    undoFocus.current = target;
    void attempt(undo, { failure: UNDO_FAILED }).then((result) => {
      if (result.ok) return;
      undoFocus.current = null;
      focusRow(target.kind, undefined);
    });
  };

  /** Runs one write for the open sheet and settles the sheet with its toast. */
  const run = async <T extends Expense | Sweep>(write: () => Promise<Done<T>>, gone: string): Promise<SaveResult> => {
    const opened = sheet.opened();
    try {
      const { written, text, row, list, removed } = await write();
      const id = written.record.id;
      // The Undo stays while the record is as this write left it: the same object in memory, or
      // still absent after a delete.
      const current = () => {
        const now = (latest.current?.[list] as (Expense | Sweep)[] | undefined)?.find((x) => x.id === id);
        return removed ? !now : now === written.record;
      };
      sheet.settle(opened, { text, undo: undoing(written.undo, row), current });
      return true;
    } catch (error) {
      // The store has been re-read meanwhile, so the tiles show the categories that remain.
      if (error instanceof MissingCategory) return CATEGORY_GONE;
      // A restore in another window replaced the data: the shell closes this sheet and says so.
      if (error instanceof StaleWrite) return REPLACED_ELSEWHERE;
      if (!(error instanceof RecordGone)) return false;
      sheet.settle(opened, { text: gone });
      return true;
    }
  };

  const saveNew = (draft: EntryDraft) => run(async () => {
    const written = await actions.addExpense(draft);
    const e = written.record;
    return { written, list: 'expenses', row: { kind: 'edit' }, text: savedMessage(e.amountCents, categoryName(e.categoryId), e.date, today) };
  }, ENTRY_GONE);

  const saveEdit = (draft: EntryDraft) => {
    const original = sheet.expense;
    if (!original) return Promise.resolve(false);
    const changes = changedFields(toDraft(original), draft);
    return run(async () => {
      const written = await actions.patchExpense(original.id, changes);
      const e = written.record;
      return { written, list: 'expenses', row: { kind: 'edit', id: e.id }, text: updatedMessage(e.amountCents, categoryName(e.categoryId), e.date, today) };
    }, ENTRY_GONE);
  };

  const deleteEditing = () => {
    const original = sheet.expense;
    if (!original) return Promise.resolve(false);
    return run(async () => {
      const written = await actions.removeExpense(original.id);
      const e = written.record;
      return { written, list: 'expenses', removed: true, row: { kind: 'edit', id: e.id }, text: deletedMessage(e.amountCents, categoryName(e.categoryId)) };
    }, ENTRY_GONE);
  };

  const saveSweep = (fields: AmountFields) => run(async () => {
    const written = await actions.addSweep(fields);
    const s = written.record;
    return { written, list: 'sweeps', row: { kind: 'sweep-edit' }, text: sweepSavedMessage(s.amountCents, s.date, today) };
  }, SWEEP_GONE);

  const saveSweepEdit = (fields: AmountFields) => {
    const original = sheet.sweep;
    if (!original) return Promise.resolve(false);
    const changes = changedFields(toFields(original), fields);
    return run(async () => {
      const written = await actions.patchSweep(original.id, changes);
      const s = written.record;
      return { written, list: 'sweeps', row: { kind: 'sweep-edit', id: s.id }, text: sweepUpdatedMessage(s.amountCents, s.date, today) };
    }, SWEEP_GONE);
  };

  const deleteSweep = () => {
    const original = sheet.sweep;
    if (!original) return Promise.resolve(false);
    return run(async () => {
      const written = await actions.removeSweep(original.id);
      const s = written.record;
      return { written, list: 'sweeps', removed: true, row: { kind: 'sweep-edit', id: s.id }, text: sweepDeletedMessage(s.amountCents) };
    }, SWEEP_GONE);
  };

  return { saveNew, saveEdit, deleteEditing, saveSweep, saveSweepEdit, deleteSweep };
}
