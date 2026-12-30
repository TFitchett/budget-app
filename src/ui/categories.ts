import { PALETTE_SIZE, SUGGESTED_CATEGORIES } from '../core/catalog';
import type { Category } from '../core/types';

/**
 * The category rules, shared by first run and the Categories screen. Every change here is a pure
 * function of the list as it stands: `useAppData` runs them inside its write chain, so a change
 * queued behind another is computed from the result of the one before it, never from the list as
 * it was when the person tapped.
 */

export const NAME_MAX = 24;

/** A category name as stored: trimmed, inner whitespace collapsed to one space, at most 24 characters. */
export function cleanName(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX).trimEnd();
}

/** Two names are the same category name when they match ignoring case and surrounding spaces. */
export function sameName(a: string, b: string): boolean {
  return cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
}

/** The setup suggestions no category, active or archived, has as its name, in the order setup shows them. */
export function unusedSuggestions(categories: readonly Category[]): string[] {
  return SUGGESTED_CATEGORIES.filter((name) => !categories.some((c) => sameName(c.name, name)));
}

/** The color for a new category: the palette index fewest active categories use, the lowest on a tie. */
export function nextColorIndex(categories: readonly Category[]): number {
  const counts = new Array<number>(PALETTE_SIZE).fill(0);
  for (const c of categories) {
    if (!c.archived && c.colorIndex >= 0 && c.colorIndex < PALETTE_SIZE) counts[c.colorIndex] = (counts[c.colorIndex] ?? 0) + 1;
  }
  let best = 0;
  for (let i = 1; i < PALETTE_SIZE; i++) if ((counts[i] ?? 0) < (counts[best] ?? 0)) best = i;
  return best;
}

/** Why a change was refused: the screen shows the message beside the field or the row. */
export type Refusal = 'name-taken' | 'name-blank' | 'last-category';

/** The refusal's message: `Dining out is already a category.` names the category that has the name, as stored. */
function refusalMessage(reason: Refusal, existing = ''): string {
  return reason === 'name-taken' ? `${existing} is already a category.`
    : reason === 'name-blank' ? 'Enter a name.'
    : 'Keep at least one category.';
}

export class CategoryRefusal extends Error {
  constructor(readonly reason: Refusal, existing?: string) {
    super(refusalMessage(reason, existing));
    this.name = 'CategoryRefusal';
  }
}

const byOrder = (a: Category, b: Category) => a.order - b.order;

/** The active categories in their order: the order of the tiles, the list and legend tie-breaks. */
export function activeInOrder(categories: readonly Category[]): Category[] {
  return categories.filter((c) => !c.archived).sort(byOrder);
}

/** The archived categories in their order. */
export function archivedInOrder(categories: readonly Category[]): Category[] {
  return categories.filter((c) => c.archived).sort(byOrder);
}

/** Numbers `active` 0, 1, 2… and `archived` after them, so `order` is dense and unique. */
function numbered(active: readonly Category[], archived: readonly Category[]): Category[] {
  return [
    ...active.map((c, i) => ({ ...c, archived: false, order: i })),
    ...archived.map((c, i) => ({ ...c, archived: true, order: active.length + i })),
  ];
}

/**
 * Every category, renumbered as the app keeps them: the active ones 0, 1, 2… in their order, then
 * the archived ones after them. Categories that share an `order` keep their place in the list. A
 * restore runs a backup's categories through this, so a hand-edited file with gaps or repeats in
 * `order` comes back dense.
 */
export function withDenseOrder(categories: readonly Category[]): Category[] {
  return numbered(activeInOrder(categories), archivedInOrder(categories));
}

/**
 * Numbers `active` 0, 1, 2… and `archived` after them, so `order` stays dense and unique among the
 * active categories (and unique overall), and returns only the records that differ from `before`.
 */
function settle(before: readonly Category[], active: Category[], archived: Category[]): Category[] {
  const old = new Map(before.map((c) => [c.id, c]));
  const next = numbered(active, archived);
  return next.filter((c) => {
    const was = old.get(c.id);
    return !was || was.name !== c.name || was.order !== c.order || was.archived !== c.archived || was.colorIndex !== c.colorIndex;
  });
}

function find(categories: readonly Category[], id: string): Category {
  const found = categories.find((c) => c.id === id);
  if (!found) throw new Error(`No category with id ${id}`);
  return found;
}

/** Refuses a blank name, or one another category (active or archived) already has. */
function checkedName(categories: readonly Category[], text: string, selfId?: string): string {
  const name = cleanName(text);
  if (!name) throw new CategoryRefusal('name-blank');
  const taken = categories.find((c) => c.id !== selfId && sameName(c.name, name));
  if (taken) throw new CategoryRefusal('name-taken', taken.name);
  return name;
}

/** A new active category at the end of the list, in the least-used color. */
export function addCategory(categories: readonly Category[], text: string, id: string): Category[] {
  const name = checkedName(categories, text);
  const added: Category = { id, name, colorIndex: nextColorIndex(categories), order: 0, archived: false };
  return settle(categories, [...activeInOrder(categories), added], archivedInOrder(categories));
}

/** The category under its new name; nothing to write when the name is unchanged. */
export function renameCategory(categories: readonly Category[], id: string, text: string): Category[] {
  const current = find(categories, id);
  const name = checkedName(categories, text, id);
  return name === current.name ? [] : [{ ...current, name }];
}

/** Swaps an active category with its neighbor; nothing at either end. */
export function moveCategory(categories: readonly Category[], id: string, step: -1 | 1): Category[] {
  const active = activeInOrder(categories);
  const from = active.findIndex((c) => c.id === id);
  const to = from + step;
  if (from === -1 || to < 0 || to >= active.length) return [];
  const moved = [...active];
  [moved[from], moved[to]] = [moved[to]!, moved[from]!];
  return settle(categories, moved, archivedInOrder(categories));
}

/**
 * Archives an active category, refusing the last one. Returns the changes and the position it held
 * among the active categories, so Undo can put it back there. An archived one is left alone.
 */
export function archiveCategory(categories: readonly Category[], id: string): { changed: Category[]; position: number } {
  const active = activeInOrder(categories);
  const position = active.findIndex((c) => c.id === id);
  if (position === -1) {
    find(categories, id);
    return { changed: [], position: -1 };
  }
  if (active.length === 1) throw new CategoryRefusal('last-category');
  const archived = [...archivedInOrder(categories), active[position]!];
  return { changed: settle(categories, active.filter((c) => c.id !== id), archived), position };
}

/**
 * Makes an archived category active again with its own color: at the end of the list, or at
 * `position` (clamped) when Undo puts back an archive. An active one is left alone. Refuses
 * (`name-taken`) when an active category has its name, a state a restored backup can hold.
 */
export function restoreCategory(categories: readonly Category[], id: string, position?: number): Category[] {
  const current = find(categories, id);
  if (!current.archived) return [];
  const active = activeInOrder(categories);
  const taken = active.find((c) => sameName(c.name, current.name));
  if (taken) throw new CategoryRefusal('name-taken', taken.name);
  const at = position === undefined ? active.length : Math.max(0, Math.min(position, active.length));
  active.splice(at, 0, current);
  return settle(categories, active, archivedInOrder(categories).filter((c) => c.id !== id));
}
