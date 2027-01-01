import { useState } from 'preact/hooks';
import type { SharedExpense } from '../../core/shared';
import type { Category, LocalDate } from '../../core/types';
import { AmountSheet, EditActions, useAmountForm, type AmountFields, type SaveResult } from './AmountSheet';
import { CategoryTiles } from './CategoryTiles';
import { SplitChips, splitLine, useSplit, type People, type SharedFields } from './SplitChips';

export type EntryMode = 'add' | 'edit';

/** The fields an entry sheet collects. `note` holds the expense's title, trimmed. */
export interface EntryDraft extends AmountFields { categoryId: string; /** Set for a shared expense, whose amount is then the whole bill. */ shared?: SharedFields }

export interface EntrySheetProps {
  mode: EntryMode;
  /** Every category; the sheet shows the active ones in their order, plus an edited entry's own. */
  categories: Category[];
  today: LocalDate;
  /** The entry being edited. Add mode starts empty, dated today. */
  initial?: EntryDraft;
  /** The pair, once this phone has one: the add sheet then offers **Shared**. */
  people?: People | null;
  /** Add mode: opens with **Shared** already on (the Shared tab's Add). */
  startShared?: boolean;
  /** The shared expense being edited. `initial` holds its total. */
  shared?: SharedExpense;
  /**
   * Saves the draft. Resolves true once saved (the caller closes the sheet), false when the save
   * failed and the sheet stays open with its fields intact.
   */
  onSave: (draft: EntryDraft) => Promise<SaveResult>;
  /** Edit mode: deletes the entry. Resolves as `onSave` does. */
  onDelete?: () => Promise<SaveResult>;
  onClose: () => void;
}

const TITLES: Record<EntryMode, string> = { add: 'Add expense', edit: 'Edit expense' };
const SHARED_TITLE = 'Edit shared expense';
const TILE_LABELS: Record<EntryMode, string> = { add: 'Tap a category to save', edit: 'Category' };
/** In place of the label once there is an amount and no title. */
const TITLE_HINTS: Record<EntryMode, string> = { add: 'Add a title, then tap a category', edit: 'Add a title to save' };

/**
 * The expense sheet: the amount sheet with a title and category tiles. In add mode a tile tap saves,
 * once there is an amount and a title. An expense saved before titles were required may stay without
 * one; no other can lose its title. In edit mode a tile tap selects, **Save changes**
 * saves once something differs from the saved entry, and **Delete** deletes.
 */
export function EntrySheet({ mode, categories, today, initial, people = null, startShared = false, shared, onSave, onDelete, onClose }: EntrySheetProps) {
  const form = useAmountForm(initial, today);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const split = useSplit(people, shared, startShared, form.cents);
  const splitChanged = !!shared && !!split.fields && (split.fields.paidBy !== shared.paidBy || split.fields.aCents !== shared.aCents || split.fields.bCents !== shared.bCents);
  const changed = !!initial && (form.changed || categoryId !== initial.categoryId || splitChanged);
  const needsTitle = form.fields.note === '' && (mode === 'add' || !!initial?.note);
  const canSave = changed && form.cents > 0 && !needsTitle && split.ok;
  const draft = (id: string): EntryDraft => ({ ...form.fields, categoryId: id, ...(split.fields ? { shared: split.fields } : {}) });

  const pickCategory = (id: string) => {
    form.clearFailed();
    if (mode === 'edit') {
      setCategoryId(id);
      return;
    }
    if (form.cents > 0 && !needsTitle && split.ok) void form.write(() => onSave(draft(id)));
  };

  const askTitle = needsTitle && form.cents > 0 && !split.open;
  const showSplit = split.on && !!people && (form.cents > 0 || split.open);
  const hint = askTitle ? TITLE_HINTS[mode] : showSplit ? splitLine(split, people) : TILE_LABELS[mode];

  return (
    <AmountSheet
      form={form}
      variant={`expense ${mode}`}
      title={shared ? SHARED_TITLE : TITLES[mode]}
      titled
      today={today}
      hint={hint}
      hintSpoken={askTitle || (split.on && form.cents > 0)}
      under={people && (mode === 'add' || shared) && <SplitChips state={split} people={people} />}
      onEscape={() => {
        if (!split.open) return false;
        split.close();
        return true;
      }}
      onClose={onClose}
      actions={mode === 'edit' && (
        <EditActions
          canSave={canSave}
          onSave={() => void form.write(() => onSave(draft(categoryId)))}
          onDelete={() => { if (onDelete) void form.write(onDelete); }}
        />
      )}
    >
      <CategoryTiles
        categories={categories}
        label={TILE_LABELS[mode]}
        disabled={mode === 'add' && (form.cents <= 0 || needsTitle || !split.ok)}
        selected={mode === 'edit' ? categoryId : undefined}
        keep={initial?.categoryId}
        onPick={pickCategory}
      />
    </AmountSheet>
  );
}
