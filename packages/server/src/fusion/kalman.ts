import type { Vec2 } from '@tfc/shared';
import { add, at, build, eye, inv2, mul, sub, transpose, type Mat } from './matrix';

/** Constant-velocity model. State x = [px, py, vx, vy]; P is its 4x4 covariance. */
export interface KfState {
  readonly x: readonly number[];
  readonly P: Mat;
}

const H: Mat = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
];
const Ht = transpose(H);

export function initState(z: Vec2, R: Mat, velocityVariance: number): KfState {
  return {
    x: [z.x, z.y, 0, 0],
    P: build(4, 4, (i, j) => {
      if (i < 2 && j < 2) return at(R, i, j);
      return i === j ? velocityVariance : 0;
    }),
  };
}

/** Propagate `dt` seconds with white-noise-acceleration process noise (variance `accelVar`, m^2/s^4). */
export function predict(s: KfState, dt: number, accelVar: number): KfState {
  if (dt <= 0) return s;
  const F = build(4, 4, (i, j) => (i === j ? 1 : i < 2 && j === i + 2 ? dt : 0));
  const dt2 = dt * dt;
  const dt3 = dt2 * dt;
  const dt4 = dt3 * dt;
  const Q = build(4, 4, (i, j) => {
    if (i % 2 !== j % 2) return 0;
    const pi = i < 2;
    const pj = j < 2;
    if (pi && pj) return (dt4 / 4) * accelVar;
    if (pi !== pj) return (dt3 / 2) * accelVar;
    return dt2 * accelVar;
  });
  const x = mul(F, s.x.map((v) => [v])).map((r) => r[0] ?? 0);
  return { x, P: add(mul(mul(F, s.P), transpose(F)), Q) };
}

export interface Innovation {
  readonly y: readonly [number, number];
  readonly S: Mat;
  /** Squared Mahalanobis distance of the measurement from the prediction. */
  readonly d2: number;
}

export function innovation(s: KfState, z: Vec2, R: Mat): Innovation {
  const y: [number, number] = [z.x - (s.x[0] ?? 0), z.y - (s.x[1] ?? 0)];
  const S = add(mul(mul(H, s.P), Ht), R);
  const Si = inv2(S);
  const d2 = y[0] * (at(Si, 0, 0) * y[0] + at(Si, 0, 1) * y[1]) + y[1] * (at(Si, 1, 0) * y[0] + at(Si, 1, 1) * y[1]);
  return { y, S, d2 };
}

/** Measurement update using the Joseph form, which keeps P symmetric positive-definite. */
export function update(s: KfState, z: Vec2, R: Mat): KfState {
  const { y, S } = innovation(s, z, R);
  const K = mul(mul(s.P, Ht), inv2(S)); // 4x2
  const x = s.x.map((v, i) => v + at(K, i, 0) * y[0] + at(K, i, 1) * y[1]);
  const IKH = sub(eye(4), mul(K, H));
  const P = add(mul(mul(IKH, s.P), transpose(IKH)), mul(mul(K, R), transpose(K)));
  return { x, P };
}
