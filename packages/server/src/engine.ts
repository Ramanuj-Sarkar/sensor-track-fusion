import { millis, PROTOCOL_VERSION, type ClientMessage, type Snapshot } from '@tfc/shared';
import { computeMetrics } from './fusion/metrics';
import { Tracker } from './fusion/tracker';
import { ARENA, Simulator } from './sim/simulator';

export interface EngineOptions {
  seed?: number;
  vessels?: number;
  aircraft?: number;
}

/** Simulator + tracker + operator controls. Transport-agnostic so it can be tested without sockets. */
export class Engine {
  private sim: Simulator;
  private tracker = new Tracker();
  private paused = false;
  private rate = 1;

  constructor(private readonly options: EngineOptions = {}) {
    this.sim = this.createSim(options.seed);
  }

  hello() {
    return { type: 'hello' as const, protocolVersion: PROTOCOL_VERSION, arena: ARENA };
  }

  apply(msg: ClientMessage): string | undefined {
    switch (msg.type) {
      case 'pause':
        this.paused = true;
        return undefined;
      case 'resume':
        this.paused = false;
        return undefined;
      case 'set_rate':
        this.rate = msg.rate;
        return undefined;
      case 'set_sensor':
        return this.sim.setSensorOnline(msg.sensorId, msg.online) ? undefined : `unknown sensor ${msg.sensorId}`;
      case 'reset':
        this.sim = this.createSim(msg.seed ?? this.options.seed);
        this.tracker = new Tracker();
        return undefined;
    }
  }

  /** Advance by `tickMs` of wall time (scaled by the playback rate) and return the new picture. */
  tick(tickMs: number): Snapshot {
    if (!this.paused) {
      this.sim.step(tickMs * this.rate);
      this.tracker.ingest(this.sim.drain(), this.sim.time);
    }
    return this.snapshot();
  }

  snapshot(): Snapshot {
    const now = this.sim.time;
    this.tracker.advance(now);
    const tracks = this.tracker.snapshot(now);
    const truth = this.sim.truth();
    return {
      type: 'snapshot',
      time: millis(now),
      paused: this.paused,
      rate: this.rate,
      sensors: this.sim.sensorStatus(),
      tracks,
      truth,
      metrics: computeMetrics(tracks, truth),
    };
  }

  private createSim(seed = 42): Simulator {
    return new Simulator({ seed, vessels: this.options.vessels ?? 8, aircraft: this.options.aircraft ?? 4 });
  }
}
