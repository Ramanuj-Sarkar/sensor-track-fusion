import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assignGated, hungarian } from '../src/fusion/hungarian';

const total = (cost: number[][], a: number[]) => a.reduce((s, c, r) => s + (c >= 0 ? (cost[r]?.[c] ?? 0) : 0), 0);

/** Exhaustive optimum for small matrices (rows <= cols), used as an oracle. */
function bruteForce(cost: number[][]): number {
  const rows = cost.length;
  const cols = cost[0]?.length ?? 0;
  let best = Infinity;
  const go = (r: number, used: number, sum: number) => {
    if (r === rows) {
      best = Math.min(best, sum);
      return;
    }
    for (let c = 0; c < cols; c++) if (!(used & (1 << c))) go(r + 1, used | (1 << c), sum + (cost[r]?.[c] ?? 0));
  };
  go(0, 0, 0);
  return best;
}

describe('hungarian', () => {
  it('solves a classic 3x3 instance', () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    const a = hungarian(cost);
    expect(total(cost, a)).toBe(5);
    expect([...a].sort()).toEqual([0, 1, 2]);
  });

  it('beats the greedy choice where greedy is wrong', () => {
    // Greedy takes the 0 first and is forced into 100; the optimum is 1 + 1.
    const cost = [
      [0, 1],
      [1, 100],
    ];
    expect(hungarian(cost)).toEqual([1, 0]);
  });

  it('handles more columns than rows', () => {
    const cost = [
      [9, 2, 7, 8],
      [6, 4, 3, 7],
    ];
    expect(total(cost, hungarian(cost))).toBe(5);
  });

  it('handles more rows than columns, leaving some rows unassigned', () => {
    const cost = [
      [9, 2],
      [6, 4],
      [1, 8],
    ];
    const a = hungarian(cost);
    expect(a.filter((c) => c >= 0)).toHaveLength(2);
    expect(total(cost, a)).toBe(3); // row 0 -> col 1 (2), row 2 -> col 0 (1)
    expect(a[1]).toBe(-1);
  });

  it('handles empty input', () => {
    expect(hungarian([])).toEqual([]);
    expect(hungarian([[], []])).toEqual([-1, -1]);
  });

  it('matches the brute-force optimum on random matrices (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 3 }),
        fc.array(fc.integer({ min: 0, max: 50 }), { minLength: 64, maxLength: 64 }),
        (n, extra, pool) => {
          const m = n + extra;
          const cost = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => pool[(i * 8 + j) % 64] ?? 0));
          const a = hungarian(cost);
          expect(new Set(a).size).toBe(n); // one-to-one
          expect(total(cost, a)).toBe(bruteForce(cost));
        },
      ),
      { numRuns: 300 },
    );
  });

  it('is correct on tall matrices too (property, transpose path)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 3 }),
        fc.array(fc.integer({ min: 0, max: 50 }), { minLength: 49, maxLength: 49 }),
        (cols, extra, pool) => {
          const rows = cols + extra;
          const cost = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => pool[(i * 7 + j) % 49] ?? 0));
          const a = hungarian(cost);
          const transposed = Array.from({ length: cols }, (_, j) => cost.map((r) => r[j] ?? 0));
          expect(a.filter((c) => c >= 0)).toHaveLength(cols);
          expect(total(cost, a)).toBe(bruteForce(transposed));
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('assignGated', () => {
  it('never returns a forbidden pairing', () => {
    const X = Infinity;
    expect(assignGated([[X, X], [X, 3]])).toEqual([[1, 1]]);
    expect(assignGated([[X]])).toEqual([]);
  });

  it('maximises the number of allowed pairs before minimising cost', () => {
    const X = Infinity;
    // Cheapest single pair is (0,0)=1, but taking it blocks row 1, whose only option is column 0.
    expect(assignGated([[1, 50], [2, X]]).sort()).toEqual([[0, 1], [1, 0]]);
  });
});
