import { describe, expect, it } from 'vitest';
import { ARC_GAP, MIN_ARC, sliceArcs } from '../../src/ui/components/Donut';

const drawnPlusGaps = (arcs: { length: number }[]) =>
  arcs.reduce((t, a) => t + a.length, 0) + arcs.filter((a) => a.length > 0).length * ARC_GAP;

describe('sliceArcs', () => {
  it('gives small slices at least the minimum arc, taken from the largest', () => {
    const arcs = sliceArcs([98000, 1000, 1000]); // $980, $10, $10
    expect(arcs[1]!.length).toBeGreaterThanOrEqual(MIN_ARC);
    expect(arcs[2]!.length).toBeGreaterThanOrEqual(MIN_ARC);
    // Shares 98, 1, 1. Each small slot grows from 1 to 1.6; the largest gives up 1.2 and draws 96.8 - 0.6.
    expect(arcs[0]!.length).toBeCloseTo(96.2, 9);
    expect(arcs[1]!.length).toBeCloseTo(1, 9);
    expect(drawnPlusGaps(arcs)).toBeCloseTo(100, 9);
  });

  it('keeps each slice inside its own slot, so none paints over the next', () => {
    const arcs = sliceArcs([500000, 1, 1, 1, 300000, 200000]);
    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i]!;
      expect(a.length).toBeGreaterThanOrEqual(MIN_ARC);
      const next = arcs[i + 1];
      const end = a.start + a.length;
      expect(next ? next.start - end : 100 + arcs[0]!.start - end).toBeCloseTo(ARC_GAP, 9);
    }
    expect(drawnPlusGaps(arcs)).toBeCloseTo(100, 9);
  });

  it('draws shares in proportion when every slice clears the minimum', () => {
    const arcs = sliceArcs([5000, 3000, 2000]);
    expect(arcs.map((a) => a.length)).toEqual([50 - ARC_GAP, 30 - ARC_GAP, 20 - ARC_GAP].map((n) => expect.closeTo(n, 9)));
    expect(arcs.map((a) => a.start)).toEqual([0.3, 50.3, 80.3].map((n) => expect.closeTo(n, 9)));
  });

  it('takes the tiny slices\' minimum from every larger slice in proportion, so equal slices draw equal', () => {
    // Two halves and five 1-cent slices: each tiny slot grows to the floor, and the halves pay alike.
    const arcs = sliceArcs([5000, 5000, 1, 1, 1, 1, 1]);
    expect(arcs[0]!.length).toBeCloseTo(arcs[1]!.length, 9);
    for (const a of arcs.slice(2)) expect(a.length).toBeCloseTo(MIN_ARC, 9);
    expect(drawnPlusGaps(arcs)).toBeCloseTo(100, 9);
  });

  it('charges each larger slice by its share above the floor and never draws one past the next', () => {
    const amounts = [600000, 300000, 100000, 1, 1];
    const total = amounts.reduce((t, a) => t + a, 0);
    const floor = MIN_ARC + ARC_GAP;
    const arcs = sliceArcs(amounts);
    // What each of the three larger slots gave up, against its share above the floor.
    const given = [0, 1, 2].map((i) => (amounts[i]! / total) * 100 - (arcs[i]!.length + ARC_GAP));
    const above = [0, 1, 2].map((i) => (amounts[i]! / total) * 100 - floor);
    expect(given[0]! / given[1]!).toBeCloseTo(above[0]! / above[1]!, 9);
    expect(given[1]! / given[2]!).toBeCloseTo(above[1]! / above[2]!, 9);
    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i]!;
      const next = arcs[i + 1];
      const end = a.start + a.length;
      expect(next ? next.start - end : 100 + arcs[0]!.start - end).toBeCloseTo(ARC_GAP, 9);
    }
    expect(drawnPlusGaps(arcs)).toBeCloseTo(100, 9);
  });

  it('draws one slice as the whole ring and nothing for no spending', () => {
    expect(sliceArcs([1234])).toEqual([{ start: 0, length: 100 }]);
    expect(sliceArcs([])).toEqual([]);
  });
});
