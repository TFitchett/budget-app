import type { LocalDate } from '../../core/types';
import { AmountSheet, EditActions, useAmountForm, type AmountFields, type SaveResult } from './AmountSheet';

export type SweepMode = 'add' | 'edit';

const TITLES: Record<SweepMode, string> = { add: 'Add sweep', edit: 'Edit sweep' };

/**
 * The sweep sheet: the amount sheet with no categories. Add mode saves with **Save sweep** once the
 * amount is above zero; edit mode has **Save changes**, once something differs, and **Delete**.
 * `onSave` and `onDelete` resolve true once written (the caller closes the sheet), false when the
 * write failed and the sheet stays open with its fields intact.
 */
export function SweepSheet({ mode, today, initial, onSave, onDelete, onClose }: {
  mode: SweepMode;
  today: LocalDate;
  /** The sweep being edited. Add mode starts empty, dated today. */
  initial?: AmountFields;
  onSave: (fields: AmountFields) => Promise<SaveResult>;
  onDelete?: () => Promise<SaveResult>;
  onClose: () => void;
}) {
  const form = useAmountForm(initial, today);
  const canSave = form.cents > 0 && (mode === 'add' || form.changed);
  const save = () => { if (canSave) void form.write(() => onSave(form.fields)); };

  return (
    <AmountSheet
      form={form}
      variant={`sweep ${mode}`}
      title={TITLES[mode]}
      today={today}
      onClose={onClose}
      actions={mode === 'edit' ? (
        <EditActions canSave={canSave} onSave={save} onDelete={() => { if (onDelete) void form.write(onDelete); }} />
      ) : (
        <button type="button" class="primary" disabled={!canSave} onClick={save}>Save sweep</button>
      )}
    />
  );
}
