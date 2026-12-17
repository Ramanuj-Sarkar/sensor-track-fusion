import { millis, sensorId, type AisReport, type OpticalReport, type RadarReport } from '@tfc/shared';

export const radarAt = (target: { x: number; y: number }, t: number, origin = { x: 0, y: 0 }, id = 'R1'): RadarReport => ({
  sensor: 'radar',
  sensorId: sensorId(id),
  time: millis(t),
  origin,
  range: Math.hypot(target.x - origin.x, target.y - origin.y),
  bearing: Math.atan2(target.y - origin.y, target.x - origin.x),
  sigmaRange: 30,
  sigmaBearing: 0.0087,
});

export const aisAt = (target: { x: number; y: number }, t: number, mmsi: string): AisReport => ({
  sensor: 'ais',
  sensorId: sensorId('AIS'),
  time: millis(t),
  mmsi,
  position: target,
  sigma: 8,
});

export const opticalAt = (target: { x: number; y: number }, t: number, classification: OpticalReport['classification']): OpticalReport => ({
  sensor: 'optical',
  sensorId: sensorId('EO'),
  time: millis(t),
  position: target,
  sigma: 45,
  classification,
});
