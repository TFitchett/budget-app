import type { Ref } from 'preact';
import { NAME_MAX } from '../categories';
import { Icon } from './Icon';

/**
 * A category name field with its Add button, shared by first run (`Add your own`) and the
 * Categories screen (`New category`). The field caps typing at 24 characters; the caller cleans
 * the name with `cleanName`. A problem shows under the row in a live region that stays in the page,
 * so it is announced once, and the field names it with `aria-describedby`.
 */
export function AddNameForm({ id, label, value, problem, addDisabled, onInput, onAdd, inputRef }: {
  id: string;
  label: string;
  value: string;
  problem?: string | null;
  addDisabled?: boolean;
  onInput: (value: string) => void;
  onAdd: () => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <form
      class="addname"
      onSubmit={(event) => {
        event.preventDefault();
        onAdd();
      }}
    >
      <label class="field-label" for={id}>{label}</label>
      <div class="row">
        <input
          id={id}
          ref={inputRef}
          type="text"
          autocomplete="off"
          enterKeyHint="done"
          maxLength={NAME_MAX}
          placeholder="Coffee, Kids, Car"
          value={value}
          class={problem ? 'invalid' : undefined}
          aria-invalid={problem ? 'true' : undefined}
          aria-describedby={problem ? `${id}-error` : undefined}
          onInput={(e) => onInput(e.currentTarget.value)}
        />
        <button type="submit" class="secondary" aria-label="Add category" disabled={addDisabled}>
          <Icon name="plus" />Add
        </button>
      </div>
      <div aria-live="polite">
        {problem && <p id={`${id}-error`} class="field-error"><Icon name="warning" />{problem}</p>}
      </div>
    </form>
  );
}
