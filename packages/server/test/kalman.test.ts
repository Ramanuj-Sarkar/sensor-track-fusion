import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initState, innovation, predict, update } from '../src/fusion/kalman';
import { at } from '../src/fusion/matrix';

const R = [
  [100, 0],
  [0, 100],
];

describe('kalman filter', () => {
  it('predict moves position by velocity * dt and grows uncertainty', () => {
    const s0 = { x: [0, 0, 10, -5], P: initState({ x: 0, y: 0 }, R, 25).P };
    const s1 = predict(s0, 2, 0.25);
    expect(s1.x[0]).toBeCloseTo(20);
    expect(s1.x[1]).toBeCloseTo(-10);
    expect(at(s1.P, 0, 0)).toBeGreaterThan(at(s0.P, 0, 0));
  });

  it('predict with dt <= 0 is the identity', () => {
    const s = initState({ x: 1, y: 2 }, R, 25);
    expect(predict(s, 0, 1)).toBe(s);
    expect(predict(s, -3, 1)).toBe(s);
  });

  it('update pulls the estimate toward the measurement and shrinks uncertainty', () => {
    const s = initState({ x: 0, y: 0 }, R, 25);
    const u = update(s, { x: 10, y: 0 }, R);
    expect(u.x[0]).toBeGreaterThan(0);
    expect(u.x[0]).toBeLessThan(10);
    expect(at(u.P, 0, 0)).toBeLessThan(at(s.P, 0, 0));
  });

  it('keeps the covariance symmetric and positive over many updates (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: -500, max: 500, noNaN: true })), {
          minLength: 1,
          maxLength: 30,
        }),
        (zs) => {
          let s = initState({ x: 0, y: 0 }, R, 900);
          for (const [x, y] of zs) {
            s = update(predict(s, 1, 0.25), { x, y }, R);
            expect(at(s.P, 0, 0)).toBeGreaterThan(0);
            expect(at(s.P, 1, 1)).toBeGreaterThan(0);
            expect(at(s.P, 0, 1)).toBeCloseTo(at(s.P, 1, 0), 6);
          }
        },
      ),
    );
  });

  it('converges on a constant-velocity target', () => {
    let s = initState({ x: 0, y: 0 }, R, 900);
    for (let k = 1; k <= 40; k++) s = update(predict(s, 1, 0.01), { x: 20 * k, y: -10 * k }, R);
    expect(s.x[2]).toBeCloseTo(20, 0);
    expect(s.x[3]).toBeCloseTo(-10, 0);
  });

  it('Mahalanobis distance is 0 at the prediction and grows with offset', () => {
    const s = initState({ x: 0, y: 0 }, R, 25);
    expect(innovation(s, { x: 0, y: 0 }, R).d2).toBeCloseTo(0);
    expect(innovation(s, { x: 50, y: 0 }, R).d2).toBeGreaterThan(innovation(s, { x: 10, y: 0 }, R).d2);
  });
});
