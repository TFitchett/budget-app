/**
 * A write's toast while a sheet holds it back. It shows once that sheet has closed, never over it.
 * `current` reports whether what the write left is still as it left it; while it is, the Undo would
 * put back exactly the state before the write.
 */
export interface HeldToast {
  text: string;
  undo?: () => void;
  current?: () => boolean;
}

/**
 * The toast to show for a held one. It keeps its Undo only while the record is still as the write
 * left it: once a later write has changed it, that Undo would also take back the later change, so
 * the message shows alone.
 */
export function releaseToast(held: HeldToast): { text: string; undo?: () => void } {
  const keepUndo = held.undo && (held.current ? held.current() : true);
  return keepUndo ? { text: held.text, undo: held.undo } : { text: held.text };
}
