import { describe, expect, it } from 'vitest';
import { toMeasurement } from '../src/fusion/measurement';
import { at } from '../src/fusion/matrix';
import { aisAt, opticalAt, radarAt } from './helpers';

describe('toMeasurement', () => {
  it('converts radar polar reports to Cartesian around the sensor origin', () => {
    const m = toMeasurement(radarAt({ x: 3000, y: 4000 }, 0, { x: 1000, y: 1000 }));
    expect(m.z.x).toBeCloseTo(3000);
    expect(m.z.y).toBeCloseTo(4000);
    expect(m.kind).toBe('radar');
  });

  it('radar covariance is anisotropic, larger across-range at long range', () => {
    const near = toMeasurement(radarAt({ x: 500, y: 0 }, 0));
    const far = toMeasurement(radarAt({ x: 8000, y: 0 }, 0));
    // Target on the x axis: along-range = x, cross-range = y.
    expect(at(far.R, 1, 1)).toBeGreaterThan(at(near.R, 1, 1));
    expect(at(far.R, 1, 1)).toBeGreaterThan(at(far.R, 0, 0));
  });

  it('carries identity and classification from cooperative / optical reports', () => {
    expect(toMeasurement(aisAt({ x: 1, y: 2 }, 0, 'M1'))).toMatchObject({ identity: 'M1', classification: 'vessel' });
    expect(toMeasurement(opticalAt({ x: 1, y: 2 }, 0, 'aircraft'))).toMatchObject({ classification: 'aircraft' });
  });
});
