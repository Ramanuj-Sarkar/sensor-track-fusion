import {
  millis,
  trackId,
  type Classification,
  type SensorKind,
  type SensorReport,
  type Track,
  type TrackStatus,
} from '@tfc/shared';
import { initState, innovation, predict, update, type KfState } from './kalman';
import { at } from './matrix';
import { toMeasurement, type Measurement } from './measurement';

export interface TrackerConfig {
  /** Squared-Mahalanobis gate. 9.21 is the 99% bound for 2 degrees of freedom. */
  gateD2: number;
  /** White-noise acceleration variance, m^2/s^4. */
  accelVariance: number;
  /** Initial velocity standard deviation, m/s. */
  initialSpeedSigma: number;
  /** Updates needed before a tentative track is confirmed. */
  confirmHits: number;
  /** Tentative tracks die after this long without an update. */
  tentativeDropMs: number;
  /** Confirmed tracks go to coasting after this long without an update. */
  coastAfterMs: number;
  /** Confirmed/coasting tracks are dropped after this long without an update. */
  dropAfterMs: number;
  /** Reports older than (now - staleMs) are discarded. */
  staleMs: number;
  /** A sensor counts as "contributing" if it updated the track this recently. */
  contributorWindowMs: number;
}

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  gateD2: 9.21,
  accelVariance: 0.25,
  initialSpeedSigma: 30,
  confirmHits: 3,
  tentativeDropMs: 4000,
  coastAfterMs: 3000,
  dropAfterMs: 15000,
  staleMs: 5000,
  contributorWindowMs: 6000,
};

interface InternalTrack {
  id: number;
  kf: KfState;
  /** Time the filter state refers to. */
  time: number;
  status: TrackStatus;
  hits: number;
  lastUpdate: number;
  identity?: string;
  classification: Classification;
  lastSeen: Map<SensorKind, number>;
}

export interface IngestResult {
  used: number;
  stale: number;
}

/**
 * Multi-sensor, multi-target tracker: per-track Kalman filters, Mahalanobis-gated
 * nearest-neighbour association with hard identity matching for cooperative (AIS)
 * reports, and an M-of-N style lifecycle (tentative -> confirmed -> coasting -> dropped).
 *
 * Reports may arrive late and out of order. Each batch is processed in measurement-time
 * order, and reports older than `staleMs` are discarded rather than corrupting a track.
 */
export class Tracker {
  private readonly tracks = new Map<number, InternalTrack>();
  private nextId = 1;

  constructor(private readonly config: TrackerConfig = DEFAULT_TRACKER_CONFIG) {}

  get size(): number {
    return this.tracks.size;
  }

  ingest(reports: readonly SensorReport[], now: number): IngestResult {
    const measurements = reports
      .map(toMeasurement)
      .sort((a, b) => a.time - b.time);
    let used = 0;
    let stale = 0;
    for (const m of measurements) {
      if (m.time < now - this.config.staleMs) {
        stale++;
        continue;
      }
      this.assimilate(m);
      used++;
    }
    return { used, stale };
  }

  /** Run track lifecycle rules at time `now`. */
  advance(now: number): void {
    const cfg = this.config;
    for (const t of [...this.tracks.values()]) {
      const silent = now - t.lastUpdate;
      if (t.status === 'tentative') {
        if (silent > cfg.tentativeDropMs) this.tracks.delete(t.id);
      } else if (silent > cfg.dropAfterMs) {
        this.tracks.delete(t.id);
      } else if (silent > cfg.coastAfterMs) {
        t.status = 'coasting';
      }
    }
  }

  /** The current picture, with every track extrapolated to `now`. */
  snapshot(now: number): Track[] {
    const out: Track[] = [];
    for (const t of this.tracks.values()) {
      const kf = predict(t.kf, Math.max(0, (now - t.time) / 1000), this.config.accelVariance);
      const sensors = [...t.lastSeen.entries()]
        .filter(([, seen]) => now - seen <= this.config.contributorWindowMs)
        .map(([kind]) => kind);
      out.push({
        id: trackId(t.id),
        status: t.status,
        position: { x: kf.x[0] ?? 0, y: kf.x[1] ?? 0 },
        velocity: { x: kf.x[2] ?? 0, y: kf.x[3] ?? 0 },
        covariance: { xx: at(kf.P, 0, 0), xy: at(kf.P, 0, 1), yy: at(kf.P, 1, 1) },
        classification: t.classification,
        ...(t.identity === undefined ? {} : { identity: t.identity }),
        hits: t.hits,
        lastUpdate: millis(t.lastUpdate),
        sensors,
      });
    }
    return out.sort((a, b) => a.id - b.id);
  }

  private assimilate(m: Measurement): void {
    const target = this.associate(m);
    if (!target) {
      this.spawn(m);
      return;
    }
    const dt = (m.time - target.time) / 1000;
    if (dt > 0) {
      target.kf = predict(target.kf, dt, this.config.accelVariance);
      target.time = m.time;
    }
    // dt <= 0: an out-of-order report. Fold it in at the filter's current time;
    // the error is bounded by staleMs and is far cheaper than re-running history.
    target.kf = update(target.kf, m.z, m.R);
    target.hits++;
    target.lastUpdate = Math.max(target.lastUpdate, m.time);
    target.lastSeen.set(m.kind, Math.max(target.lastSeen.get(m.kind) ?? 0, m.time));
    if (m.identity !== undefined) target.identity = m.identity;
    if (m.classification !== undefined && m.classification !== 'unknown') target.classification = m.classification;
    if (target.status === 'coasting') target.status = 'confirmed';
    if (target.status === 'tentative' && target.hits >= this.config.confirmHits) target.status = 'confirmed';
  }

  private associate(m: Measurement): InternalTrack | undefined {
    let best: InternalTrack | undefined;
    let bestD2 = Infinity;
    for (const t of this.tracks.values()) {
      // Two different cooperative identities can never be the same target.
      if (m.identity !== undefined && t.identity !== undefined && t.identity !== m.identity) continue;
      // A matching identity is a hard association regardless of geometry.
      if (m.identity !== undefined && t.identity === m.identity) return t;
      const dt = Math.max(0, (m.time - t.time) / 1000);
      const { d2 } = innovation(predict(t.kf, dt, this.config.accelVariance), m.z, m.R);
      if (d2 <= this.config.gateD2 && d2 < bestD2) {
        best = t;
        bestD2 = d2;
      }
    }
    return best;
  }

  private spawn(m: Measurement): void {
    const id = this.nextId++;
    const lastSeen = new Map<SensorKind, number>([[m.kind, m.time]]);
    const track: InternalTrack = {
      id,
      kf: initState(m.z, m.R, this.config.initialSpeedSigma ** 2),
      time: m.time,
      status: 'tentative',
      hits: 1,
      lastUpdate: m.time,
      classification: m.classification ?? 'unknown',
      lastSeen,
    };
    if (m.identity !== undefined) track.identity = m.identity;
    this.tracks.set(id, track);
  }
}
