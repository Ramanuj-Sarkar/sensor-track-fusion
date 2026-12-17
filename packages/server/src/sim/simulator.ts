import {
  millis,
  sensorId,
  type Arena,
  type SensorKind,
  type SensorReport,
  type SensorStatus,
  type TruthPoint,
  type Vec2,
} from '@tfc/shared';
import { createRng, type Rng } from './rng';
import { spawnTarget, stepTarget, type Target } from './world';

export const ARENA: Arena = { width: 20000, height: 20000 };

interface SensorSpec {
  id: string;
  kind: SensorKind;
  position: Vec2;
  range: number;
  /** Scan / report period, ms. */
  period: number;
  /** Probability of detecting an in-range target per scan. */
  pd: number;
  /** Delivery latency range, ms. Reports may therefore arrive out of order. */
  latency: readonly [number, number];
}

export const DEFAULT_SENSORS: readonly SensorSpec[] = [
  { id: 'RADAR-W', kind: 'radar', position: { x: 5000, y: 6000 }, range: 9500, period: 2000, pd: 0.9, latency: [80, 500] },
  { id: 'RADAR-E', kind: 'radar', position: { x: 15000, y: 14000 }, range: 9500, period: 2000, pd: 0.9, latency: [80, 500] },
  { id: 'EO-1', kind: 'optical', position: { x: 10000, y: 10000 }, range: 5500, period: 1000, pd: 0.7, latency: [50, 200] },
  { id: 'AIS-1', kind: 'ais', position: { x: 10000, y: 10000 }, range: 16000, period: 2500, pd: 0.85, latency: [300, 1500] },
];

const RADAR_SIGMA_RANGE = 30;
const RADAR_SIGMA_BEARING = 0.0087; // 0.5 degrees
const RADAR_CLUTTER_PER_SCAN = 0.6;
const OPTICAL_SIGMA = 45;
const AIS_SIGMA = 8;
const SUBSTEP_MS = 100;

export interface SimulatorConfig {
  seed: number;
  vessels: number;
  aircraft: number;
  sensors?: readonly SensorSpec[];
}

interface SensorRuntime {
  spec: SensorSpec;
  online: boolean;
  nextDue: number;
}

interface Pending {
  deliverAt: number;
  report: SensorReport;
}

/** Ground-truth world plus noisy, lossy, delayed sensors observing it. Fully deterministic per seed. */
export class Simulator {
  private readonly rng: Rng;
  private readonly targets: Target[] = [];
  private readonly sensors: SensorRuntime[];
  private pending: Pending[] = [];
  private clock = 0;

  constructor(config: SimulatorConfig) {
    this.rng = createRng(config.seed);
    let id = 1;
    for (let i = 0; i < config.vessels; i++) this.targets.push(spawnTarget(id++, 'vessel', ARENA, this.rng));
    for (let i = 0; i < config.aircraft; i++) this.targets.push(spawnTarget(id++, 'aircraft', ARENA, this.rng));
    this.sensors = (config.sensors ?? DEFAULT_SENSORS).map((spec, i) => ({
      spec,
      online: true,
      nextDue: (spec.period / (i + 2)) | 0, // stagger so sensors don't all fire on the same tick
    }));
  }

  get time(): number {
    return this.clock;
  }

  truth(): TruthPoint[] {
    return this.targets.map((t) => ({ id: t.id, position: { ...t.position }, classification: t.kind }));
  }

  sensorStatus(): SensorStatus[] {
    return this.sensors.map(({ spec, online }) => ({
      id: sensorId(spec.id),
      kind: spec.kind,
      position: spec.position,
      range: spec.range,
      online,
    }));
  }

  setSensorOnline(id: string, online: boolean): boolean {
    const sensor = this.sensors.find((s) => s.spec.id === id);
    if (!sensor) return false;
    sensor.online = online;
    return true;
  }

  /** Advance simulated time, generating (and queueing) sensor reports. */
  step(dtMs: number): void {
    let remaining = dtMs;
    while (remaining > 0) {
      const slice = Math.min(SUBSTEP_MS, remaining);
      remaining -= slice;
      this.clock += slice;
      for (const t of this.targets) stepTarget(t, slice / 1000, ARENA, this.rng);
      for (const s of this.sensors) this.scan(s);
    }
  }

  /** Reports whose delivery time has been reached, in delivery order. */
  drain(): SensorReport[] {
    const due = this.pending.filter((p) => p.deliverAt <= this.clock).sort((a, b) => a.deliverAt - b.deliverAt);
    this.pending = this.pending.filter((p) => p.deliverAt > this.clock);
    return due.map((p) => p.report);
  }

  private scan(s: SensorRuntime): void {
    while (s.nextDue <= this.clock) {
      s.nextDue += s.spec.period;
      if (!s.online) continue;
      for (const report of this.observe(s.spec)) {
        const [lo, hi] = s.spec.latency;
        this.pending.push({ deliverAt: this.clock + this.rng.range(lo, hi), report });
      }
    }
  }

  private observe(spec: SensorSpec): SensorReport[] {
    const out: SensorReport[] = [];
    const time = millis(this.clock);
    const id = sensorId(spec.id);
    const inRange = this.targets.filter(
      (t) => Math.hypot(t.position.x - spec.position.x, t.position.y - spec.position.y) <= spec.range,
    );
    const rng = this.rng;

    switch (spec.kind) {
      case 'radar': {
        for (const t of inRange) {
          if (!rng.chance(spec.pd)) continue;
          const dx = t.position.x - spec.position.x;
          const dy = t.position.y - spec.position.y;
          out.push({
            sensor: 'radar',
            sensorId: id,
            time,
            origin: spec.position,
            range: Math.max(0, Math.hypot(dx, dy) + rng.gauss() * RADAR_SIGMA_RANGE),
            bearing: Math.atan2(dy, dx) + rng.gauss() * RADAR_SIGMA_BEARING,
            sigmaRange: RADAR_SIGMA_RANGE,
            sigmaBearing: RADAR_SIGMA_BEARING,
          });
        }
        // False alarms, uniform over the coverage disc.
        for (let i = rng.poisson(RADAR_CLUTTER_PER_SCAN); i > 0; i--) {
          out.push({
            sensor: 'radar',
            sensorId: id,
            time,
            origin: spec.position,
            range: spec.range * Math.sqrt(rng.next()),
            bearing: rng.range(-Math.PI, Math.PI),
            sigmaRange: RADAR_SIGMA_RANGE,
            sigmaBearing: RADAR_SIGMA_BEARING,
          });
        }
        break;
      }
      case 'ais':
        for (const t of inRange) {
          if (t.kind !== 'vessel' || !rng.chance(spec.pd)) continue;
          out.push({
            sensor: 'ais',
            sensorId: id,
            time,
            mmsi: `MMSI-${String(200000000 + t.id)}`,
            position: { x: t.position.x + rng.gauss() * AIS_SIGMA, y: t.position.y + rng.gauss() * AIS_SIGMA },
            sigma: AIS_SIGMA,
          });
        }
        break;
      case 'optical':
        for (const t of inRange) {
          if (!rng.chance(spec.pd)) continue;
          out.push({
            sensor: 'optical',
            sensorId: id,
            time,
            position: { x: t.position.x + rng.gauss() * OPTICAL_SIGMA, y: t.position.y + rng.gauss() * OPTICAL_SIGMA },
            sigma: OPTICAL_SIGMA,
            classification: rng.chance(0.85) ? t.kind : 'unknown',
          });
        }
        break;
    }
    return out;
  }
}
