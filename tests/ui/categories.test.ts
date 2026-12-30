import { describe, expect, it } from 'vitest';
import type { Category } from '../../src/core/types';
import {
  activeInOrder, addCategory, archiveCategory, archivedInOrder, CategoryRefusal, cleanName, moveCategory,
  nextColorIndex, renameCategory, restoreCategory, sameName, unusedSuggestions,
} from '../../src/ui/categories';

const cat = (id: string, order: number, colorIndex = order % 8, archived = false): Category =>
  ({ id, name: id[0]!.toUpperCase() + id.slice(1), colorIndex, order, archived });

/** Applies the changed records onto the list, as the store and memory do (merge by id). */
const apply = (list: Category[], changed: Category[]) =>
  list.map((c) => changed.find((x) => x.id === c.id) ?? c).concat(changed.filter((x) => !list.some((c) => c.id === x.id)));
const names = (list: Category[]) => activeInOrder(list).map((c) => c.name);
const orders = (list: Category[]) => activeInOrder(list).map((c) => c.order);
const refusal = (work: () => unknown) => {
  try { work(); } catch (e) { return e instanceof CategoryRefusal ? e.reason : 'other'; }
  return null;
};
const refusalText = (work: () => unknown) => {
  try { work(); } catch (e) { return e instanceof CategoryRefusal ? e.message : 'other'; }
  return null;
};

const three = () => [cat('groceries', 0), cat('dining', 1), cat('transport', 2)];

describe('cleanName', () => {
  it('trims, collapses inner whitespace and caps at 24 characters', () => {
    expect(cleanName('  Dining \t  out  ')).toBe('Dining out');
    expect(cleanName('A'.repeat(30))).toBe('A'.repeat(24));
    expect(cleanName(`${'B'.repeat(23)}  C`)).toBe('B'.repeat(23));
  });
  it('matches names ignoring case and surrounding spaces', () => {
    expect(sameName(' coffee ', 'Coffee')).toBe(true);
    expect(sameName('Coffee', 'Coffees')).toBe(false);
  });
});

describe('nextColorIndex', () => {
  it('takes the lowest index on a tie', () => {
    expect(nextColorIndex([])).toBe(0);
    expect(nextColorIndex(three())).toBe(3);
  });
  it('gives a ninth category the least-used color, not the first one again', () => {
    const eight = Array.from({ length: 8 }, (_, i) => cat(`c${i}`, i));
    expect(nextColorIndex(eight)).toBe(0); // every color used once: the lowest
    const archivedFour = eight.map((c) => (c.colorIndex === 4 ? { ...c, archived: true } : c));
    expect(nextColorIndex(archivedFour)).toBe(4);
  });
  it('counts active categories only and ignores out-of-range indexes', () => {
    const list = [cat('a', 0, 0), cat('b', 1, 0, true), cat('c', 2, 1), cat('d', 3, 42)];
    expect(nextColorIndex(list)).toBe(2);
    const doubled = [cat('a', 0, 0), cat('b', 1, 0), cat('c', 2, 1)];
    expect(nextColorIndex(doubled.concat(Array.from({ length: 6 }, (_, i) => cat(`x${i}`, 3 + i, 2 + i))))).toBe(1);
  });
});

describe('addCategory', () => {
  it('adds at the end with the next order and the least-used color', () => {
    const changed = addCategory(three(), '  Coffee ', 'new');
    expect(changed).toEqual([{ id: 'new', name: 'Coffee', colorIndex: 3, order: 3, archived: false }]);
  });
  it('refuses a blank name or one any category has, archived ones included', () => {
    const list = [...three(), cat('fun', 3, 3, true)];
    expect(refusal(() => addCategory(list, '   ', 'x'))).toBe('name-blank');
    expect(refusal(() => addCategory(list, ' GROCERIES', 'x'))).toBe('name-taken');
    expect(refusal(() => addCategory(list, 'fun', 'x'))).toBe('name-taken');
  });
  it('names the category that has the name, as stored, and asks for a name when blank', () => {
    const list = [...three(), cat('fun', 3, 3, true)];
    expect(refusalText(() => addCategory(list, ' GROCERIES', 'x'))).toBe('Groceries is already a category.');
    expect(refusalText(() => addCategory(list, 'fun', 'x'))).toBe('Fun is already a category.');
    expect(refusalText(() => addCategory(list, '   ', 'x'))).toBe('Enter a name.');
    expect(refusalText(() => renameCategory(three(), 'dining', 'transport'))).toBe('Transport is already a category.');
    expect(refusalText(() => restoreCategory([...three(), { ...cat('dining2', 3, 3, true), name: ' DINING ' }], 'dining2'))).toBe('Dining is already a category.');
  });
  it('keeps archived categories after the active ones', () => {
    const list = [cat('groceries', 0), cat('fun', 1, 1, true)];
    const next = apply(list, addCategory(list, 'Coffee', 'coffee'));
    expect(orders(next)).toEqual([0, 1]);
    expect(archivedInOrder(next).map((c) => c.order)).toEqual([2]);
  });
});

describe('renameCategory', () => {
  it('renames, cleaned, and allows a change of case to its own name', () => {
    expect(renameCategory(three(), 'dining', '  Eating   out ')).toEqual([{ ...cat('dining', 1), name: 'Eating out' }]);
    expect(renameCategory(three(), 'dining', 'DINING')).toEqual([{ ...cat('dining', 1), name: 'DINING' }]);
    expect(renameCategory(three(), 'dining', ' Dining ')).toEqual([]);
  });
  it('refuses blank and taken names', () => {
    expect(refusal(() => renameCategory(three(), 'dining', ''))).toBe('name-blank');
    expect(refusal(() => renameCategory(three(), 'dining', 'transport'))).toBe('name-taken');
  });
});

describe('moveCategory', () => {
  it('swaps with the neighbor and keeps the order dense', () => {
    const list = three();
    const once = apply(list, moveCategory(list, 'groceries', 1));
    expect(names(once)).toEqual(['Dining', 'Groceries', 'Transport']);
    const twice = apply(once, moveCategory(once, 'groceries', 1));
    expect(names(twice)).toEqual(['Dining', 'Transport', 'Groceries']);
    expect(orders(twice)).toEqual([0, 1, 2]);
  });
  it('does nothing at either end', () => {
    expect(moveCategory(three(), 'groceries', -1)).toEqual([]);
    expect(moveCategory(three(), 'transport', 1)).toEqual([]);
  });
  it('repairs gaps and duplicates in the stored order as it moves', () => {
    const list = [cat('groceries', 0), cat('dining', 4), cat('transport', 4)];
    const next = apply(list, moveCategory(list, 'transport', -1));
    expect(names(next)).toEqual(['Groceries', 'Transport', 'Dining']);
    expect(orders(next)).toEqual([0, 1, 2]);
  });
});

describe('archiveCategory and restoreCategory', () => {
  it('archives, closes the gap and reports the position', () => {
    const list = three();
    const { changed, position } = archiveCategory(list, 'dining');
    expect(position).toBe(1);
    const next = apply(list, changed);
    expect(names(next)).toEqual(['Groceries', 'Transport']);
    expect(orders(next)).toEqual([0, 1]);
    expect(archivedInOrder(next).map((c) => c.id)).toEqual(['dining']);
  });
  it('refuses the last active category', () => {
    const list = [cat('groceries', 0), cat('fun', 1, 1, true)];
    expect(refusal(() => archiveCategory(list, 'groceries'))).toBe('last-category');
  });
  it('leaves an archived category alone', () => {
    const list = [...three(), cat('fun', 3, 3, true)];
    expect(archiveCategory(list, 'fun')).toEqual({ changed: [], position: -1 });
  });
  it('restores to the end with its own color', () => {
    const list = three();
    const archived = apply(list, archiveCategory(list, 'groceries').changed);
    const restored = apply(archived, restoreCategory(archived, 'groceries'));
    expect(names(restored)).toEqual(['Dining', 'Transport', 'Groceries']);
    expect(orders(restored)).toEqual([0, 1, 2]);
    expect(restored.find((c) => c.id === 'groceries')!.colorIndex).toBe(0);
  });
  it('restores at a position for Undo, clamped to the list', () => {
    const list = three();
    const archived = apply(list, archiveCategory(list, 'dining').changed);
    expect(names(apply(archived, restoreCategory(archived, 'dining', 1)))).toEqual(['Groceries', 'Dining', 'Transport']);
    expect(names(apply(archived, restoreCategory(archived, 'dining', 9)))).toEqual(['Groceries', 'Transport', 'Dining']);
  });
  it('refuses a restore whose name an active category has, ignoring case', () => {
    const list = [...three(), { ...cat('dining2', 3, 3, true), name: ' DINING ' }];
    expect(refusal(() => restoreCategory(list, 'dining2'))).toBe('name-taken');
    // Two archived categories may share a name: only the active list counts.
    const both = [cat('groceries', 0), { ...cat('fun', 1, 1, true) }, { ...cat('fun2', 2, 2, true), name: 'Fun' }];
    expect(names(apply(both, restoreCategory(both, 'fun')))).toEqual(['Groceries', 'Fun']);
  });
  it('leaves an active category alone', () => {
    expect(restoreCategory(three(), 'dining')).toEqual([]);
  });
});

describe('unusedSuggestions', () => {
  it('lists the suggestions no category has yet, in the order setup shows them', () => {
    const list = [{ ...cat('a', 0), name: 'Groceries' }, { ...cat('b', 1), name: 'Coffee' }];
    expect(unusedSuggestions(list)).toEqual([
      'Dining out', 'Transport', 'Fun', 'Shopping', 'Health', 'Pets', 'Travel', 'Home', 'Gifts', 'Personal care', 'Subscriptions',
    ]);
  });

  it('leaves out a name in another case, and an archived category, which has its own Restore', () => {
    const list = [{ ...cat('a', 0), name: 'dining OUT' }, { ...cat('b', 1), name: 'Pets', archived: true }];
    expect(unusedSuggestions(list)).not.toContain('Dining out');
    expect(unusedSuggestions(list)).not.toContain('Pets');
    expect(unusedSuggestions(list)).toHaveLength(10);
  });
});
