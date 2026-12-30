import { useEffect, useRef } from 'preact/hooks';

export const TOAST_MS = 5000;
export const SAVE_FAILED = 'Could not save. Try again.';
export const UNDO_FAILED = 'Could not undo. Try again.';
/** A write refused because a restore in another window replaced the data this copy held. */
export const REPLACED_ELSEWHERE = 'This budget was replaced from a backup in another window. Your last change was not saved.';
/** First-run setup refused because another window had set up first; this copy now shows that setup. */
export const SETUP_TAKEN = 'This budget was already set up in another window.';

export interface ToastMessage {
  /** Changes with every toast, so a replacement restarts the timer and the fade. */
  id: number;
  text: string;
  /** Present when the change can be taken back. */
  undo?: () => void;
}

/** What `attempt` resolves to: the action's value, or `ok: false` after the failure toast. */
export type Outcome<T> = { ok: true; value: T } | { ok: false };
export interface AttemptOptions {
  /** The caller reports the failure itself: no toast. */
  silent?: boolean;
  /** The toast's text on failure, in place of `SAVE_FAILED`. */
  failure?: string;
}
export type Attempt = <T>(work: () => Promise<T>, options?: AttemptOptions) => Promise<Outcome<T>>;

/**
 * One toast at a time, above the tab bar and clear of the Add button. The `role="status"` region
 * stays in the page so each new message is announced; the message leaves after 5 seconds.
 */
export function Toast({ toast, onDone }: { toast: ToastMessage | null; onDone: (id: number) => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => onDone(toast.id), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast?.id]);

  // A second tap on Undo in the same task, before the toast leaves, must not undo twice.
  const used = useRef<number | null>(null);
  const undo = (t: ToastMessage) => {
    if (used.current === t.id || !t.undo) return;
    used.current = t.id;
    onDone(t.id);
    t.undo();
  };

  return (
    <div class="toast" role="status">
      {toast && (
        <div class={toast.undo ? 'body' : 'body passive'} key={toast.id}>
          <p>{toast.text}</p>
          {toast.undo && <button type="button" class="undo" onClick={() => undo(toast)}>Undo</button>}
        </div>
      )}
    </div>
  );
}
