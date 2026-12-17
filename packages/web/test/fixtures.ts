import { millis, sensorId, trackId, type Snapshot, type Track } from '@tfc/shared';

export const track = (id: number, patch: Partial<Track> = {}): Track => ({
  id: trackId(id),
  status: 'confirmed',
  position: { x: 1000 * id, y: 500 },
  velocity: { x: 3, y: 4 },
  covariance: { xx: 400, xy: 0, yy: 100 },
  classification: 'vessel',
  hits: 5,
  lastUpdate: millis(0),
  sensors: ['radar'],
  ...patch,
});

export const snapshot = (time: number, patch: Partial<Snapshot> = {}): Snapshot => ({
  type: 'snapshot',
  time: millis(time),
  paused: false,
  rate: 1,
  sensors: [{ id: sensorId('RADAR-W'), kind: 'radar', position: { x: 0, y: 0 }, range: 9000, online: true }],
  tracks: [],
  truth: [],
  metrics: { matched: 0, rmse: 0, falseTracks: 0, missedTargets: 0 },
  ...patch,
});
