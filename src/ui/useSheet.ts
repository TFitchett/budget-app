import { useLayoutEffect, useRef } from 'preact/hooks';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled)';
// A downward drag on the sheet's handle past this many pixels closes the sheet.
const DRAG_CLOSE_PX = 96;

export interface SheetOptions {
  onClose: () => void;
  /** Escape is offered here first; return true when it closed something inside the sheet. */
  onEscape?: () => boolean;
}

/** Keeps Tab and Shift+Tab inside the panel, wrapping from the last control to the first and back. */
function trapTab(event: KeyboardEvent, root: HTMLElement | null) {
  if (!root) return;
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  if (!root.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && (active === first || active === root)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * The behavior every bottom sheet shares: focus moves to the panel on open and stays inside it,
 * Escape closes, and a downward drag on the handle moves the panel with the finger and, past the
 * threshold, closes it, as a phone's own sheets do. The caller renders `.sheet` with a `.panel`
 * holding `panel` and spreads `drag` on its grabber and title.
 */
export function useSheet({ onClose, onEscape }: SheetOptions) {
  const panel = useRef<HTMLElement>(null);
  const latest = useRef({ onClose, onEscape });
  latest.current = { onClose, onEscape };

  // Layout effects, so focus and the key listener are in place before the next event.
  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    // Read on the document, so Escape and Tab work wherever focus sits while the sheet is open.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!latest.current.onEscape?.()) latest.current.onClose();
      } else if (event.key === 'Tab') {
        trapTab(event, panel.current);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const dragging = useRef<{ id: number; y: number; dy: number } | null>(null);
  const drag = {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest('button')) return;
      dragging.current = { id: event.pointerId, y: event.clientY, dy: 0 };
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      const d = dragging.current;
      if (!d || d.id !== event.pointerId || !panel.current) return;
      d.dy = Math.max(0, event.clientY - d.y);
      panel.current.style.transform = d.dy > 0 ? `translateY(${d.dy}px)` : '';
    },
    onPointerUp: (event: PointerEvent) => endDrag(event),
    onPointerCancel: (event: PointerEvent) => endDrag(event),
  };
  const endDrag = (event: PointerEvent) => {
    const d = dragging.current;
    if (!d || d.id !== event.pointerId) return;
    dragging.current = null;
    if (d.dy > DRAG_CLOSE_PX) latest.current.onClose();
    else panel.current?.style.removeProperty('transform');
  };

  return { panel, drag };
}
