import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { addDays, dayLabel, isValidLocalDate } from '../../core/dates';
import type { LocalDate } from '../../core/types';
import { Icon } from './Icon';

export const NOTE_MAX = 140;

/**
 * Which of an amount sheet's options is open (the date choices or the note field), and the focus
 * that goes with it: the note field takes focus as it opens, and closing an option puts focus back
 * on its chip. The sheet reads `open` so Escape closes an option before the sheet.
 */
export function useDateNoteOptions() {
  const [open, setOpen] = useState<'date' | 'note' | null>(null);
  const dateChip = useRef<HTMLButtonElement>(null);
  const noteChip = useRef<HTMLButtonElement>(null);
  const noteInput = useRef<HTMLInputElement>(null);

  // Focus the note field in the same task as the tap, so the phone raises its keyboard.
  useLayoutEffect(() => {
    if (open === 'note') noteInput.current?.focus();
  }, [open]);

  /** Closes the date choices or the note field and puts focus back on its chip. */
  const close = () => {
    const was = open;
    setOpen(null);
    // The chip comes back on the next render; focus it there.
    requestAnimationFrame(() => (was === 'date' ? dateChip : noteChip).current?.focus());
  };

  return { open, setOpen, close, dateChip, noteChip, noteInput };
}

export type DateNoteOptions = ReturnType<typeof useDateNoteOptions>;

/**
 * The date and note chips under the amount, or the date choices or the note field in their place.
 * For an expense (`titled`) the note is its title: the field is always there, beside the date.
 */
export function DateNoteChips({ options, today, date, note, titled = false, onDate, onNote }: {
  options: DateNoteOptions;
  today: LocalDate;
  date: LocalDate;
  note: string;
  titled?: boolean;
  onDate: (date: LocalDate) => void;
  onNote: (note: string) => void;
}) {
  const { open, setOpen, close, dateChip, noteChip, noteInput } = options;
  const yesterday = addDays(today, -1);
  const trimmedNote = note.trim();

  const chooseDate = (next: LocalDate) => {
    if (!isValidLocalDate(next)) return;
    onDate(next);
    close();
  };

  if (open === 'date') {
    return (
      <div class="chips" role="group" aria-label="Date">
        <button type="button" class="chip" aria-pressed={date === today} onClick={() => chooseDate(today)}>Today</button>
        <button type="button" class="chip" aria-pressed={date === yesterday} onClick={() => chooseDate(yesterday)}>Yesterday</button>
        <label class="chip pick">
          <Icon name="calendar" />
          <span>Pick a date</span>
          <input
            type="date"
            aria-label="Pick a date"
            value={date}
            onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* the tap opens it anyway */ } }}
            // Typing in the field can pass through valid dates on the way to the one meant
            // (0202 on the way to 2027), so input only records; change, on the picker's Set
            // or Done, also closes the choices.
            onInput={(e) => { if (isValidLocalDate(e.currentTarget.value)) onDate(e.currentTarget.value); }}
            onChange={(e) => chooseDate(e.currentTarget.value)}
          />
        </label>
      </div>
    );
  }

  return (
    <div class={titled || open === 'note' ? 'chips wide' : 'chips'}>
      <button type="button" class="chip" ref={dateChip} onClick={() => setOpen('date')}>
        <Icon name="calendar" />
        <span class="vh">Date: </span>
        <span class="text">{dayLabel(date, today)}</span>
      </button>
      {titled || open === 'note' ? (
        <div class="notefield">
          <Icon name="note" />
          <input
            ref={noteInput}
            type="text"
            aria-label={titled ? 'Title' : 'Note'}
            aria-required={titled ? 'true' : undefined}
            placeholder={titled ? 'Title' : 'What was it for?'}
            maxLength={NOTE_MAX}
            autocomplete="off"
            enterKeyHint="done"
            value={note}
            onInput={(e) => onNote(e.currentTarget.value)}
            onKeyDown={(e) => {
              // Enter only closes the field: a save needs a category tap or Save changes. The
              // field stays open on blur, so a tap elsewhere never moves the chips under the finger.
              if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                // The title field stays; leaving it puts the phone's keyboard away, off the categories.
                if (titled) e.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
                else close();
              }
            }}
          />
        </div>
      ) : (
        <button type="button" class="chip" ref={noteChip} onClick={() => setOpen('note')}>
          <Icon name="note" />
          {trimmedNote ? <><span class="vh">Note: </span><span class="text">{trimmedNote}</span></> : 'Add note'}
        </button>
      )}
    </div>
  );
}
