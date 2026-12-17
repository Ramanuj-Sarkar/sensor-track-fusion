import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { at, eye, inv2, mul, transpose } from '../src/fusion/matrix';

describe('matrix', () => {
  it('multiplies and transposes', () => {
    const a = [
      [1, 2, 3],
      [4, 5, 6],
    ];
    expect(mul(a, transpose(a))).toEqual([
      [14, 32],
      [32, 77],
    ]);
    expect(mul(eye(2), a)).toEqual(a);
    expect(() => mul(a, a)).toThrow(/dimension/);
  });

  it('treats out-of-range reads as 0', () => {
    expect(at([[1]], 3, 3)).toBe(0);
  });

  it('inverts 2x2 matrices (property: M * inv(M) = I)', () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.double({ min: -50, max: 50, noNaN: true }),
          fc.double({ min: -50, max: 50, noNaN: true }),
          fc.double({ min: -50, max: 50, noNaN: true }),
          fc.double({ min: -50, max: 50, noNaN: true }),
        ),
        ([a, b, c, d]) => {
          fc.pre(Math.abs(a * d - b * c) > 1e-3);
          const m = [
            [a, b],
            [c, d],
          ];
          const p = mul(m, inv2(m));
          expect(at(p, 0, 0)).toBeCloseTo(1, 6);
          expect(at(p, 1, 1)).toBeCloseTo(1, 6);
          expect(at(p, 0, 1)).toBeCloseTo(0, 6);
          expect(at(p, 1, 0)).toBeCloseTo(0, 6);
        },
      ),
    );
  });

  it('refuses to invert a singular matrix', () => {
    expect(() =>
      inv2([
        [1, 2],
        [2, 4],
      ]),
    ).toThrow(/singular/);
  });
});
