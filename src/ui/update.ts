import { useEffect, useState } from 'preact/hooks';

/**
 * The link between the service worker registration (in `main.tsx`) and the shell. A new version
 * that has installed and waits is offered here; the shell shows the offer as the Update ready
 * banner. When the new version takes control, every open copy reloads onto it:
 * - the copy whose Reload was tapped reloads at once, after its writes in flight;
 * - any other copy with a sheet open keeps it, with what the person has typed, until the sheet
 *   closes or the page is hidden, then reloads, after its writes in flight.
 */

type Apply = () => Promise<void>;

let offer: Apply | null = null;
const listeners = new Set<() => void>();
let beforeReload: () => Promise<void> = () => Promise.resolve();
/** True once Reload was tapped in this copy. */
let reloadTappedHere = false;
let sheetOpen = false;
/** Resolves the wait of a reload held back by an open sheet. */
let releaseHeld: (() => void) | null = null;

/** Called by the registration when a new version waits. `apply` hands the app to it. */
export function offerUpdate(apply: Apply) {
  offer = () => {
    reloadTappedHere = true;
    return apply();
  };
  for (const listener of listeners) listener();
}

/** The waiting version's `apply`, or null while there is none. Re-renders when one arrives. */
export function useUpdateOffer(): Apply | null {
  const [current, setCurrent] = useState<Apply | null>(() => offer);
  useEffect(() => {
    const listener = () => setCurrent(() => offer);
    listeners.add(listener);
    listener();
    return () => { listeners.delete(listener); };
  }, []);
  return current;
}

/** The shell registers its `settled`, so a reload onto a new version never cuts a write short. */
export function waitBeforeReload(wait: () => Promise<void>) {
  beforeReload = wait;
}

/** The shell reports whether a sheet is open, so a reload asked for elsewhere waits for it to close. */
export function setSheetOpen(open: boolean) {
  sheetOpen = open;
  if (!open) releaseHeld?.();
}

/** Resolves once no sheet is open, or once the page is hidden (the person has left it). */
function sheetClosedOrHidden(): Promise<void> {
  if (!sheetOpen || document.visibilityState === 'hidden') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      document.removeEventListener('visibilitychange', onVisibility);
      releaseHeld = null;
      resolve();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') done(); };
    document.addEventListener('visibilitychange', onVisibility);
    releaseHeld = done;
  });
}

/** Called when a new version takes control: reloads this copy when it is safe to (see the top of this file). */
export async function reloadWhenSettled() {
  if (!reloadTappedHere) await sheetClosedOrHidden();
  await beforeReload().catch(() => undefined);
  window.location.reload();
}

/** Reloads this copy once no sheet is open (or the page is hidden) and no write is in flight. */
export async function reloadWhenIdle() {
  await sheetClosedOrHidden();
  await beforeReload().catch(() => undefined);
  window.location.reload();
}
