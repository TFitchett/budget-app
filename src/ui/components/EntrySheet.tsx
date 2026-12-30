import { useState } from 'preact/hooks';
import type { Category, LocalDate } from '../../core/types';
import { AmountSheet, EditActions, useAmountForm, type AmountFields, type SaveResult } from './AmountSheet';
import { CategoryTiles } from './CategoryTiles';

export type EntryMode = 'add' | 'edit';

/** The fields an entry sheet collects. The note arrives trimmed. */
export interface EntryDraft extends AmountFields { categoryId: string }

export interface EntrySheetProps {
  mode: EntryMode;
  /** Every category; the sheet shows the active ones in their order, plus an edited entry's own. */
  categories: Category[];
  today: LocalDate;
  /** The entry being edited. Add mode starts empty, dated today. */
  initial?: EntryDraft;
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
const TILE_LABELS: Record<EntryMode, string> = { add: 'Tap a category to save', edit: 'Category' };

/**
 * The expense sheet: the amount sheet with category tiles. In add mode a tile tap saves, so logging
 * takes the Add tap, the digits and one tile tap. In edit mode a tile tap selects, **Save changes**
 * saves once something differs from the saved entry, and **Delete** deletes.
 */
export function EntrySheet({ mode, categories, today, initial, onSave, onDelete, onClose }: EntrySheetProps) {
  const form = useAmountForm(initial, today);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const changed = !!initial && (form.changed || categoryId !== initial.categoryId);
  const canSave = changed && form.cents > 0;

  const pickCategory = (id: string) => {
    form.clearFailed();
    if (mode === 'edit') {
      setCategoryId(id);
      return;
    }
    if (form.cents > 0) void form.write(() => onSave({ ...form.fields, categoryId: id }));
  };

  return (
    <AmountSheet
      form={form}
      variant={`expense ${mode}`}
      title={TITLES[mode]}
      today={today}
      hint={TILE_LABELS[mode]}
      onClose={onClose}
      actions={mode === 'edit' && (
        <EditActions
          canSave={canSave}
          onSave={() => void form.write(() => onSave({ ...form.fields, categoryId }))}
          onDelete={() => { if (onDelete) void form.write(onDelete); }}
        />
      )}
    >
      <CategoryTiles
        categories={categories}
        label={TILE_LABELS[mode]}
        disabled={mode === 'add' && form.cents <= 0}
        selected={mode === 'edit' ? categoryId : undefined}
        keep={initial?.categoryId}
        onPick={pickCategory}
      />
    </AmountSheet>
  );
}
