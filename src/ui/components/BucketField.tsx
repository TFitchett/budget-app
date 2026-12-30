import type { Ref } from 'preact';
import { formatCents, MAX_CENTS, parseAmount } from '../../core/money';
import { Icon } from './Icon';

export const BUCKET_INVALID = 'Enter an amount above zero, such as 1800.';

/**
 * The bucket rule, shared by first run and Settings: nothing to say while the field is empty; an
 * amount past the cap names the cap; anything else that is not an amount above zero gets
 * `BUCKET_INVALID`. Returns null for a valid amount.
 */
export function bucketProblem(text: string): string | null {
  if (text.trim() === '') return null;
  const cents = parseAmount(text);
  if (cents !== null && cents > 0) return null;
  // A well-formed amount (commas only between groups of three) that parseAmount refused can only be over the cap.
  if (cents === null && /^(\d+|\d{1,3}(,\d{3})+)(\.\d{0,2})?$/.test(text.replace(/[$\s]/g, ''))) return `Enter an amount up to ${formatCents(MAX_CENTS)}.`;
  return BUCKET_INVALID;
}

/**
 * The Monthly bucket field: the label as the card's heading, the outlined money input, the problem
 * under it and a help line. The problem sits in a live region that stays in the page, so it is
 * announced once when it appears or changes, not on every keystroke; the input names it with
 * `aria-describedby` while it shows.
 */
export function BucketField({ id, value, problem, help, disabled, onInput, inputRef }: {
  id: string;
  value: string;
  problem: string | null;
  help: string;
  disabled?: boolean;
  onInput: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div class="bucketfield">
      <h2><label for={id}>Monthly bucket</label></h2>
      <div class={problem ? 'money-field invalid' : 'money-field'}>
        <span class="currency" aria-hidden="true">$</span>
        <input
          id={id}
          ref={inputRef}
          type="text"
          inputMode="decimal"
          autocomplete="off"
          enterKeyHint="done"
          placeholder="0.00"
          value={value}
          disabled={disabled}
          aria-invalid={problem ? 'true' : undefined}
          aria-describedby={problem ? `${id}-error ${id}-help` : `${id}-help`}
          onInput={(e) => onInput(e.currentTarget.value)}
        />
      </div>
      <div class="msg" aria-live="polite">
        {problem && <p id={`${id}-error`} class="field-error"><Icon name="warning" />{problem}</p>}
      </div>
      <p id={`${id}-help`} class="help">{help}</p>
    </div>
  );
}
