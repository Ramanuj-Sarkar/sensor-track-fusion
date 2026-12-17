import { assertNever, type Classification, type Millis, type SensorId, type SensorKind, type SensorReport, type Vec2 } from '@tfc/shared';
import type { Mat } from './matrix';

/** A sensor report normalised to a Cartesian position with covariance. */
export interface Measurement {
  readonly time: Millis;
  readonly sensorId: SensorId;
  readonly kind: SensorKind;
  readonly z: Vec2;
  readonly R: Mat;
  readonly identity?: string;
  readonly classification?: Classification;
}

const isotropic = (sigma: number): Mat => [
  [sigma * sigma, 0],
  [0, sigma * sigma],
];

/**
 * Convert any report into a Cartesian measurement. The `switch` is exhaustive:
 * adding a new sensor kind to the protocol makes this function fail to compile
 * until the new case is handled.
 */
export function toMeasurement(report: SensorReport): Measurement {
  const base = { time: report.time, sensorId: report.sensorId, kind: report.sensor } as const;
  switch (report.sensor) {
    case 'radar': {
      const { range: r, bearing: th, origin, sigmaRange, sigmaBearing } = report;
      const c = Math.cos(th);
      const s = Math.sin(th);
      // First-order propagation of polar noise: R = J diag(sr^2, sb^2) J^T
      const J = [
        [c, -r * s],
        [s, r * c],
      ] as const;
      const vr = sigmaRange * sigmaRange;
      const vb = sigmaBearing * sigmaBearing;
      const R: Mat = [
        [J[0][0] ** 2 * vr + J[0][1] ** 2 * vb, J[0][0] * J[1][0] * vr + J[0][1] * J[1][1] * vb],
        [J[0][0] * J[1][0] * vr + J[0][1] * J[1][1] * vb, J[1][0] ** 2 * vr + J[1][1] ** 2 * vb],
      ];
      return { ...base, z: { x: origin.x + r * c, y: origin.y + r * s }, R };
    }
    case 'ais':
      return { ...base, z: report.position, R: isotropic(report.sigma), identity: report.mmsi, classification: 'vessel' };
    case 'optical':
      return { ...base, z: report.position, R: isotropic(report.sigma), classification: report.classification };
    default:
      return assertNever(report, 'sensor report');
  }
}
