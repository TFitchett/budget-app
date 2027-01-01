import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { centsToKeypad, keypadDisplay, keypadToCents, pressKey, type Key } from '../../core/keypad';
import type { Cents, LocalDate } from '../../core/types';
import { useSheet } from '../useSheet';
import { DateNoteChips, useDateNoteOptions } from './DateNoteChips';
import { Icon } from './Icon';
import { Keypad } from './Keypad';
import { SAVE_FAILED } from './Toast';

/**
 * What a sheet's write resolves to: true once written (the caller closes the sheet), false when it
 * failed (the sheet says `Could not save. Try again.`), or the line to show in place of that one.
 */
export type SaveResult = boolean | string;

/** What every amount sheet collects. The note arrives trimmed. */
export interface AmountFields { amountCents: Cents; date: LocalDate; note: string }

/** The amount's size step, so the largest amount ($99,999.99) stays inside the sheet. */
function figureClass(shown: string, empty: boolean): string {
  const size = shown.length >= 10 ? ' xl' : shown.length >= 8 ? ' l' : '';
  return `figure${size}${empty ? ' zero' : ''}`;
}

/**
 * An amount sheet's state: the keypad's keys, the date, the note, the failure line and the guard
 * that runs one write at a time. `initial` is the record under edit; without it the sheet starts
 * empty, dated today.
 */
export function useAmountForm(initial: AmountFields | undefined, today: LocalDate) {
  const [keys, setKeys] = useState(() => (initial ? centsToKeypad(initial.amountCents) : ''));
  const [date, setDate] = useState<LocalDate>(initial?.date ?? today);
  const [note, setNote] = useState(initial?.note ?? '');
  // A failed write's line shows in place of the hint until the next key press (or tile tap).
  const [failed, setFailed] = useState<string | null>(null);
  // Guards a write synchronously: two taps in one task both run before a re-render.
  const busy = useRef(false);
  const options = useDateNoteOptions();

  const cents = keypadToCents(keys);
  const fields: AmountFields = { amountCents: cents, date, note: note.trim() };
  /** Edit mode: the amount, date or note differs from the record's. */
  const changed = !!initial && (cents !== initial.amountCents || date !== initial.date || fields.note !== initial.note);

  /** Runs one write at a time; a tap while one is in flight does nothing. */
  const write = async (work: () => Promise<SaveResult>) => {
    if (busy.current) return;
    busy.current = true;
    setFailed(null);
    const result = await work();
    if (result === true) return;
    busy.current = false;
    setFailed(result === false ? SAVE_FAILED : result);
  };

  const press = (key: Key) => {
    setFailed(null);
    setKeys((state) => pressKey(state, key));
  };

  return { keys, cents, fields, changed, date, setDate, note, setNote, failed, clearFailed: () => setFailed(null), options, write, press };
}

export type AmountForm = ReturnType<typeof useAmountForm>;

/**
 * The shell every amount sheet shares, from design/the-usual/entry.html: the title, the amount over
 * the date and note chips, the failure line, the keypad and the actions under it. The expense sheet
 * puts its hint and category tiles above the keypad; the sweep sheet has neither.
 */
export function AmountSheet({ form, variant, title, titled, today, hint, hintSpoken, under, onEscape, onClose, children, actions }: {
  form: AmountForm;
  /** Classes after `sheet amountsheet`: the kind and the mode, such as `expense add` or `sweep edit`. */
  variant: string;
  title: string;
  /** An expense: its note is a title, in a field that always shows. */
  titled?: boolean;
  today: LocalDate;
  /** A line over `children`, hidden from screen readers, which hear the same words as the group's name. */
  hint?: string;
  /** The hint says something the group's name does not, so screen readers get it too, as it changes. */
  hintSpoken?: boolean;
  /** Under the date and note chips. */
  under?: ComponentChildren;
  /** Offered Escape before the sheet itself; true when it closed something. */
  onEscape?: () => boolean;
  onClose: () => void;
  /** Between the hint and the keypad. */
  children?: ComponentChildren;
  /** Under the keypad, in thumb reach. */
  actions?: ComponentChildren;
}) {
  const { options } = form;
  const { panel, drag } = useSheet({
    onClose,
    // Escape closes the date choices or the note field first, then the sheet.
    onEscape: () => {
      if (!options.open) return onEscape?.() ?? false;
      options.close();
      return true;
    },
  });
  const shown = keypadDisplay(form.keys);

  return (
    <div class={`sheet amountsheet ${variant}`}>
      <div class="scrim" aria-hidden="true" onClick={onClose} />
      <section
        class="panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        tabindex={-1}
        ref={panel}
      >
        <div class="drag" {...drag}>
          <div class="grabber" aria-hidden="true" />
          <header class="head">
            <button type="button" class="close" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
            <h2 id="sheet-title">{title}</h2>
            <span />
          </header>
        </div>

        <div class="amount">
          {/* Not a live region and not an <output>: each key announces its own name, and an
              output is an implicit status region, which would also clash with the toast's. */}
          <p class={figureClass(shown, form.keys === '')}>
            <span class="vh">Amount </span>
            <span class="value" data-testid="sheet-amount">{shown}</span>
          </p>
          <DateNoteChips options={options} today={today} date={form.date} note={form.note} titled={titled} onDate={form.setDate} onNote={form.setNote} />
          {under}
        </div>

        {form.failed ? (
          <p key="failed" class="hint error" role="alert"><Icon name="warning" />{form.failed}</p>
        ) : hint ? (
          <p key="hint" class="hint" aria-hidden={hintSpoken ? undefined : 'true'} aria-live={hintSpoken ? 'polite' : undefined}>{hint}</p>
        ) : null}
        {children}

        <Keypad onKey={form.press} />

        {actions && <div class="actions">{actions}</div>}
      </section>
    </div>
  );
}

/**
 * Edit mode's pair under the keypad. **Delete** deletes with no confirmation: the toast's Undo is
 * the safety. **Save changes** waits for `canSave`.
 */
export function EditActions({ canSave, onSave, onDelete }: { canSave: boolean; onSave: () => void; onDelete: () => void }) {
  return (
    <>
      <button type="button" class="delete" onClick={onDelete}><Icon name="trash" />Delete</button>
      <button type="button" class="primary" disabled={!canSave} onClick={() => { if (canSave) onSave(); }}>Save changes</button>
    </>
  );
}
