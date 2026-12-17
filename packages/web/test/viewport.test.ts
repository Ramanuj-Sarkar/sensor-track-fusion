import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { covarianceEllipse, formatClock, makeViewport, speedOf } from '../src/lib/viewport';

const arena = { width: 20000, height: 20000 };

describe('makeViewport', () => {
  it('draws north up and keeps the arena inside the canvas', () => {
    const vp = makeViewport(arena, 520, 520, 10);
    const sw = vp.toScreen({ x: 0, y: 0 });
    const ne = vp.toScreen({ x: 20000, y: 20000 });
    expect(sw.y).toBeGreaterThan(ne.y);
    expect(ne.x).toBeGreaterThan(sw.x);
    expect(sw.x).toBeCloseTo(10);
    expect(ne.x).toBeCloseTo(510);
  });

  it('letterboxes a non-square canvas', () => {
    const vp = makeViewport(arena, 1000, 520, 10);
    expect(vp.scale).toBeCloseTo(500 / 20000);
    expect(vp.toScreen({ x: 10000, y: 10000 }).x).toBeCloseTo(500);
  });

  it('toWorld inverts toScreen (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 20000, noNaN: true }),
        fc.double({ min: 0, max: 20000, noNaN: true }),
        fc.integer({ min: 100, max: 2000 }),
        fc.integer({ min: 100, max: 2000 }),
        (x, y, w, h) => {
          const vp = makeViewport(arena, w, h);
          const back = vp.toWorld(vp.toScreen({ x, y }));
          expect(back.x).toBeCloseTo(x, 4);
          expect(back.y).toBeCloseTo(y, 4);
        },
      ),
    );
  });
});

describe('covarianceEllipse', () => {
  it('axis-aligned covariance gives n*sigma semi-axes', () => {
    const e = covarianceEllipse({ xx: 400, xy: 0, yy: 100 }, 2);
    expect(e.semiMajor).toBeCloseTo(40);
    expect(e.semiMinor).toBeCloseTo(20);
    expect(e.angle).toBeCloseTo(0);
  });

  it('a perfectly correlated covariance points along the diagonal', () => {
    const e = covarianceEllipse({ xx: 100, xy: 100, yy: 100 }, 1);
    expect(e.angle).toBeCloseTo(Math.PI / 4);
    expect(e.semiMinor).toBeCloseTo(0);
    expect(e.semiMajor).toBeCloseTo(Math.sqrt(200));
  });

  it('always yields a major axis >= minor axis and finite values (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1, max: 1e5, noNaN: true }),
        fc.double({ min: 1, max: 1e5, noNaN: true }),
        fc.double({ min: -0.99, max: 0.99, noNaN: true }),
        (xx, yy, rho) => {
          const e = covarianceEllipse({ xx, yy, xy: rho * Math.sqrt(xx * yy) }, 2);
          expect(e.semiMajor).toBeGreaterThanOrEqual(e.semiMinor);
          expect(Number.isFinite(e.angle)).toBe(true);
        },
      ),
    );
  });
});

describe('helpers', () => {
  it('formats mm:ss and speed', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(75_900)).toBe('01:15');
    expect(formatClock(-5)).toBe('00:00');
    expect(speedOf({ x: 3, y: 4 })).toBe(5);
  });
});
