import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Category } from '../../core/types';

/**
 * How many columns of the 12-column tile grid each tile spans: rows of at most four, balanced so
 * the fuller rows come first (7 tiles: 4 then 3, as in the mockup; 5 tiles: 3 then 2).
 */
export function tileSpans(count: number): number[] {
  const rows = Math.ceil(count / 4);
  const spans: number[] = [];
  let left = count;
  for (let row = 0; row < rows; row++) {
    const inRow = Math.ceil(left / (rows - row));
    for (let i = 0; i < inRow; i++) spans.push(12 / inRow);
    left -= inRow;
  }
  return spans;
}

/** The steps a tile's name takes, in order, while a word in it is wider than the tile (styles.css). */
const FIT_STEPS = ['fit-1', 'fit-2', 'fit-clip'] as const;

/** Steps a tile's name down in size, twice at most, then keeps it whole on one line with an ellipsis. */
function fitName(name: HTMLElement) {
  name.classList.remove(...FIT_STEPS);
  for (let i = 0; i < FIT_STEPS.length && name.scrollWidth > name.clientWidth; i++) {
    if (i > 0) name.classList.remove(FIT_STEPS[i - 1]!);
    name.classList.add(FIT_STEPS[i]!);
  }
}

/**
 * Sizes a scrolling tile area so it ends just under the color keys of the first row that does not
 * fit whole: the keys say there is more, and no name is cut. CSS snaps the scroll to whole rows.
 */
function fitRows(grid: HTMLElement) {
  grid.style.maxHeight = '';
  const room = grid.clientHeight;
  if (grid.scrollHeight <= room + 1) return;
  const top = grid.getBoundingClientRect().top - grid.scrollTop;
  // Each row's top, and the lowest edge of its keys, from the grid's top edge.
  const rows = new Map<number, number>();
  for (const tile of grid.querySelectorAll<HTMLElement>('.tile')) {
    const rowTop = Math.round(tile.getBoundingClientRect().top - top);
    const keyBottom = tile.querySelector('.key')!.getBoundingClientRect().bottom - top;
    rows.set(rowTop, Math.max(rows.get(rowTop) ?? 0, keyBottom));
  }
  let cut = 0;
  for (const [, keys] of [...rows].sort((a, b) => a[0] - b[0])) {
    if (keys + 3 <= room) cut = keys + 3;
  }
  if (cut > 0) grid.style.maxHeight = `${Math.floor(cut)}px`;
}

/**
 * Fits the tiles before each paint and again when the sheet's size or the text size changes: each
 * name (see `fitName`), and, when the tiles scroll, the area's height (see `fitRows`).
 */
function useTilesFit(grid: { current: HTMLDivElement | null }, names: string, many: boolean) {
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const frame = el.closest<HTMLElement>('.panel') ?? el;
    let measured = '';
    const fit = () => {
      const size = `${frame.clientWidth}x${frame.clientHeight}/${getComputedStyle(el).fontSize}`;
      if (size === measured) return;
      measured = size;
      for (const name of el.querySelectorAll<HTMLElement>('.tile .name')) fitName(name);
      if (many) fitRows(el);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [names, many]);
}

/**
 * The entry sheet's category tiles: the active categories in their order, each a button named by
 * its category and keyed by its color. The group's name is the sheet's instruction. With `selected`
 * (edit mode) each tile is a toggle, `aria-pressed` on the chosen one. `keep` names a category that
 * shows in its place even if archived: the entry's own, which stays put while another is chosen.
 */
export function CategoryTiles({ categories, label, disabled, selected, keep, onPick }: {
  categories: Category[];
  label: string;
  disabled: boolean;
  selected?: string;
  keep?: string;
  onPick: (categoryId: string) => void;
}) {
  const tiles = categories.filter((c) => !c.archived || c.id === keep).sort((a, b) => a.order - b.order);
  const spans = tileSpans(tiles.length);
  // Up to two rows never scroll on their own (a short panel scrolls as a whole instead); more
  // rows may shrink to two and a half and scroll inside, so the keypad keeps its place.
  const many = Math.ceil(tiles.length / 4) > 2;
  const grid = useRef<HTMLDivElement>(null);
  useTilesFit(grid, tiles.map((c) => c.name).join('\n'), many);
  return (
    <div class={many ? 'tiles many' : 'tiles'} role="group" aria-label={label} ref={grid}>
      {tiles.map((c, i) => (
        <button
          key={c.id}
          type="button"
          class="tile"
          style={{ gridColumn: `span ${spans[i] ?? 3}` }}
          disabled={disabled}
          aria-pressed={selected === undefined ? undefined : c.id === selected}
          onClick={() => onPick(c.id)}
        >
          <span class="key" aria-hidden="true" style={{ background: `var(--cat-${c.colorIndex})` }} />
          <span class="name">{c.name}</span>
        </button>
      ))}
    </div>
  );
}
