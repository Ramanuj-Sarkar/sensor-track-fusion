import { millis, trackId, type Track, type TruthPoint } from '@tfc/shared';
import { describe, expect, it } from 'vitest';
import { computeMetrics } from '../src/fusion/metrics';

const track = (id: number, x: number, y: number, status: Track['status'] = 'confirmed'): Track => ({
  id: trackId(id),
  status,
  position: { x, y },
  velocity: { x: 0, y: 0 },
  covariance: { xx: 1, xy: 0, yy: 1 },
  classification: 'unknown',
  hits: 3,
  lastUpdate: millis(0),
  sensors: [],
});
const truth = (id: number, x: number, y: number): TruthPoint => ({ id, position: { x, y }, classification: 'vessel' });

describe('computeMetrics', () => {
  it('computes RMSE over matched pairs', () => {
    const m = computeMetrics([track(1, 3, 4), track(2, 1000, 1000)], [truth(1, 0, 0), truth(2, 1000, 1000)]);
    expect(m).toEqual({ matched: 2, rmse: Math.sqrt(25 / 2), falseTracks: 0, missedTargets: 0 });
  });

  it('counts false tracks and missed targets, ignoring tentative tracks', () => {
    const m = computeMetrics([track(1, 0, 0), track(2, 5000, 5000), track(3, 0, 0, 'tentative')], [truth(1, 0, 0), truth(2, 9000, 9000)]);
    expect(m).toMatchObject({ matched: 1, falseTracks: 1, missedTargets: 1 });
  });

  it('matches each truth point at most once', () => {
    const m = computeMetrics([track(1, 0, 0), track(2, 10, 0)], [truth(1, 0, 0)]);
    expect(m).toMatchObject({ matched: 1, falseTracks: 1, missedTargets: 0 });
  });

  it('is zero-safe when nothing matches', () => {
    expect(computeMetrics([], [])).toEqual({ matched: 0, rmse: 0, falseTracks: 0, missedTargets: 0 });
  });
});
