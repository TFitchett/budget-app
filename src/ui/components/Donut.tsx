import type { DonutSlice } from '../../core/shares';
import { formatCents } from '../../core/money';

/** A share as the legend and the donut's label print it: `<1%` for a share above zero that rounds to 0. */
export function shareText(percent: number, cents: number): string {
  return percent === 0 && cents > 0 ? '<1%' : `${percent}%`;
}

/** The fill of a category by its palette slot, or the neutral ink for "Everything else". */
export function sliceColor(colorIndex: number | null): string {
  return colorIndex === null ? 'var(--ink-2)' : `var(--cat-${colorIndex})`;
}

const SIZE = 132;
const C = SIZE / 2;
const R = 56;
const STROKE = 16;
// The card-colored gap between slices, in pathLength units: 0.6 of 100 is 2px on the 124px ring.
export const ARC_GAP = 0.6;
// The shortest arc a slice above zero draws, about 3.3px on the ring.
export const MIN_ARC = 1;

export interface Arc { start: number; length: number }

/**
 * Where each slice draws on a ring of 100 units, starting at the top. Each slice above zero owns a
 * slot of at least `MIN_ARC + ARC_GAP`; what that floor adds is taken from every slot above it, each
 * in proportion to its share above the floor, so equal slices stay equal and none drops below the
 * floor. Each slice draws its slot less the gap, centered, so no slice paints over another. Drawn
 * lengths plus gaps total 100. One slice draws the whole ring with no gap; a slice of zero draws
 * nothing.
 *
 * The floors fit the ring only up to 62 slices above zero (62 x 1.6 = 99.2). Home draws at most
 * seven (`donutSlices` folds the rest); past 62, every slice above zero gets an equal slot.
 */
export function sliceArcs(amounts: number[]): Arc[] {
  const total = amounts.reduce((t, a) => t + Math.max(a, 0), 0);
  if (total <= 0) return amounts.map(() => ({ start: 0, length: 0 }));
  const shown = amounts.filter((a) => a > 0).length;
  if (shown === 1) return amounts.map((a) => ({ start: 0, length: a > 0 ? 100 : 0 }));

  const floor = MIN_ARC + ARC_GAP;
  const shares = amounts.map((a) => (a > 0 ? (a / total) * 100 : 0));
  const slots = shares.map((s) => (s > 0 ? Math.max(s, floor) : 0));
  const excess = slots.reduce((t, s) => t + s, 0) - 100;
  const room = slots.reduce((t, s) => t + Math.max(s - floor, 0), 0);
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    if (slot <= 0) continue;
    slots[i] = room >= excess ? slot - (excess * Math.max(slot - floor, 0)) / (room || 1) : 100 / shown;
  }

  let at = 0;
  return slots.map((slot) => {
    const arc = slot > 0 ? { start: at + ARC_GAP / 2, length: slot - ARC_GAP } : { start: at, length: 0 };
    at += slot;
    return arc;
  });
}

/**
 * Spending by category as a ring of slices from `donutSlices`, with the month's total in the middle.
 * Nothing on it is interactive: the legend beside it names every slice, and so does its label.
 */
export function Donut({ slices, totalCents }: { slices: DonutSlice[]; totalCents: number }) {
  const total = slices.reduce((t, s) => t + s.cents, 0);
  const label = `Spending by category: ${slices.map((s) => `${s.label} ${shareText(s.percent, s.cents)}`).join(', ')}`;
  const spent = formatCents(totalCents);
  const arcs = sliceArcs(slices.map((s) => s.cents));
  return (
    <div class="donut">
      <svg
        width="124"
        height="124"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role={total > 0 ? 'img' : undefined}
        aria-label={total > 0 ? label : undefined}
        aria-hidden={total > 0 ? undefined : 'true'}
        focusable="false"
      >
        <g transform={`rotate(-90 ${C} ${C})`} fill="none" stroke-width={STROKE}>
          {total === 0 && <circle class="empty" cx={C} cy={C} r={R} />}
          {total > 0 && slices.map((s, i) => {
            const arc = arcs[i] ?? { start: 0, length: 0 };
            if (arc.length <= 0) return null;
            const whole = arc.length >= 100;
            return (
              <circle
                key={s.key}
                data-slice={s.label}
                cx={C}
                cy={C}
                r={R}
                pathLength={100}
                stroke={sliceColor(s.colorIndex)}
                stroke-dasharray={whole ? undefined : `${arc.length} ${100 - arc.length}`}
                stroke-dashoffset={whole ? undefined : -arc.start}
              />
            );
          })}
        </g>
      </svg>
      <div class="center" aria-hidden="true">
        <small>Spent</small>
        <strong class={spent.length >= 10 ? 'long' : undefined}>{spent}</strong>
      </div>
    </div>
  );
}
