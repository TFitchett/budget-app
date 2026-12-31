import { formatCents } from '../../core/money';
import type { Cents, LocalDate } from '../../core/types';
import { AmountSheet, EditActions, useAmountForm, type AmountFields, type SaveResult } from './AmountSheet';

/**
 * Marks money between the two people as paid: the sheet opens on the whole balance, and a smaller
 * amount records a part payment. It is the one question before the balance clears. Edit mode
 * changes or deletes a payoff made before.
 */
export function PayoffSheet({ today, initial, limitCents, line, onSave, onDelete, onClose }: {
  today: LocalDate;
  initial: AmountFields;
  /** A new payoff's most: the balance. Edit mode has none. */
  limitCents?: Cents;
  /** Who paid whom: `Sam paid you`. */
  line: string;
  onSave: (fields: AmountFields) => Promise<SaveResult>;
  onDelete?: () => Promise<SaveResult>;
  onClose: () => void;
}) {
  const form = useAmountForm(initial, today);
  const edit = !!onDelete;
  const tooMuch = limitCents !== undefined && form.cents > limitCents;
  const canSave = form.cents > 0 && !tooMuch && (!edit || form.changed);
  const save = () => { if (canSave) void form.write(() => onSave(form.fields)); };
  return (
    <AmountSheet
      form={form}
      variant={`sweep payoff ${edit ? 'edit' : 'add'}`}
      title={edit ? 'Edit payoff' : 'Mark as paid off'}
      today={today}
      hint={tooMuch ? `The balance is ${formatCents(limitCents)}. Enter that or less.` : line}
      hintSpoken
      onClose={onClose}
      actions={edit ? (
        <EditActions canSave={canSave} onSave={save} onDelete={() => { if (onDelete) void form.write(onDelete); }} />
      ) : (
        <button type="button" class="primary" disabled={!canSave} onClick={save}>Mark {formatCents(form.cents)} as paid</button>
      )}
    />
  );
}
