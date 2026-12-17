import {
  millis,
  trackId,
  type Classification,
  type SensorKind,
  type SensorReport,
  type Track,
  type TrackStatus,
} from '@tfc/shared';
import { assignGated } from './hungarian';
import { initState, innovation, predict, update, type KfState } from './kalman';
import { at } from './matrix';
import { toMeasurement, type Measurement } from './measurement';

export interface TrackerConfig {
  /**
   * Squared-Mahalanobis gate. 16 is ~99.97% for 2 degrees of freedom. The textbook 99% (9.21)
   * is too tight once targets manoeuvre: tracks lose their target and leave coasting duplicates.
   */
  gateD2: number;
  /**
   * White-noise acceleration variance, m^2/s^4. Must cover manoeuvring aircraft (turn rates up to
   * 0.05 rad/s at 90 m/s is ~4.5 m/s^2 lateral), not just steady vessels.
   */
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
  gateD2: 16,
  accelVariance: 4,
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
 * Multi-sensor, multi-target tracker: per-track Kalman filters, Mahalanobis gating,
 * **global (Hungarian) assignment per sensor scan**, hard identity matching for cooperative
 * (AIS) reports, and a tentative -> confirmed -> coasting -> dropped lifecycle.
 *
 * A scan is the set of reports from one sensor with one timestamp. A sensor sees each
 * target at most once per scan, so within a scan the measurement-to-track mapping is
 * one-to-one, and it is chosen to minimise total Mahalanobis cost rather than letting each
 * measurement grab its nearest track independently.
 *
 * Reports may arrive late and out of order. Scans are processed in measurement-time order,
 * and reports older than `staleMs` are discarded rather than corrupting a track.
 */
export class Tracker {
  private readonly tracks = new Map<number, InternalTrack>();
  private nextId = 1;

  constructor(private readonly config: TrackerConfig = DEFAULT_TRACKER_CONFIG) {}

  get size(): number {
    return this.tracks.size;
  }

  ingest(reports: readonly SensorReport[], now: number): IngestResult {
    const measurements = reports.map(toMeasurement).sort(byScanThenPosition);
    let used = 0;
    let stale = 0;
    let scan: Measurement[] = [];
    const flush = () => {
      if (scan.length > 0) this.assimilateScan(scan);
      scan = [];
    };
    for (const m of measurements) {
      if (m.time < now - this.config.staleMs) {
        stale++;
        continue;
      }
      const first = scan[0];
      if (first && (first.time !== m.time || first.sensorId !== m.sensorId)) flush();
      scan.push(m);
      used++;
    }
    flush();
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

  /** Associate one scan's measurements with tracks, update matched tracks, then spawn the rest. */
  private assimilateScan(scan: readonly Measurement[]): void {
    const time = scan[0]?.time ?? 0;
    const claimed = new Set<number>();
    const unmatched: Measurement[] = [];

    // 1. Cooperative identity is a hard association regardless of geometry.
    for (const m of scan) {
      const byIdentity =
        m.identity === undefined ? undefined : [...this.tracks.values()].find((t) => t.identity === m.identity);
      if (byIdentity) {
        this.applyUpdate(byIdentity, m);
        claimed.add(byIdentity.id);
      } else {
        unmatched.push(m);
      }
    }

    // 2. Everything else competes for the remaining tracks: gated Mahalanobis cost, global minimum.
    const candidates = [...this.tracks.values()].filter((t) => !claimed.has(t.id));
    const predicted = candidates.map((t) => predict(t.kf, Math.max(0, (time - t.time) / 1000), this.config.accelVariance));
    const cost = unmatched.map((m) =>
      candidates.map((t, j) => {
        // Two different cooperative identities can never be the same target.
        if (m.identity !== undefined && t.identity !== undefined && t.identity !== m.identity) return Infinity;
        const { d2 } = innovation(predicted[j] as KfState, m.z, m.R);
        return d2 <= this.config.gateD2 ? d2 : Infinity;
      }),
    );
    const taken = new Set<number>();
    for (const [i, j] of assignGated(cost)) {
      const track = candidates[j];
      const m = unmatched[i];
      if (!track || !m) continue;
      this.applyUpdate(track, m);
      taken.add(i);
    }

    // 3. Spawn last, so new tracks never compete with (or absorb) measurements from their own scan.
    unmatched.forEach((m, i) => {
      if (!taken.has(i)) this.spawn(m);
    });
  }

  private applyUpdate(target: InternalTrack, m: Measurement): void {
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

/** Deterministic order: by time, then scan (sensor), then position, so scans are contiguous and ties are stable. */
function byScanThenPosition(a: Measurement, b: Measurement): number {
  return (
    a.time - b.time ||
    (a.sensorId < b.sensorId ? -1 : a.sensorId > b.sensorId ? 1 : 0) ||
    a.z.x - b.z.x ||
    a.z.y - b.z.y
  );
}
