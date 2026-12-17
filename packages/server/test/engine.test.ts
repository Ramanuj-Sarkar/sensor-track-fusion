import { sensorId } from '@tfc/shared';
import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine';

const runFor = (engine: Engine, ms: number) => {
  let snap = engine.snapshot();
  for (let t = 0; t < ms; t += 100) snap = engine.tick(100);
  return snap;
};

describe('Engine end-to-end fusion quality', () => {
  it('tracks the simulated targets accurately after warm-up', () => {
    const snap = runFor(new Engine({ seed: 42 }), 60000);
    expect(snap.truth).toHaveLength(12);
    expect(snap.metrics.matched).toBe(12);
    expect(snap.metrics.rmse).toBeLessThan(45);
    expect(snap.metrics.falseTracks).toBeLessThanOrEqual(1);
  });

  it.each([1, 2, 3, 4])('holds quality across seeds (seed %i)', (seed) => {
    const { metrics } = runFor(new Engine({ seed }), 60000);
    expect(metrics.matched).toBeGreaterThanOrEqual(11);
    expect(metrics.rmse).toBeLessThan(60);
    expect(metrics.falseTracks).toBeLessThanOrEqual(2);
  });

  it('does not leave duplicate tracks behind in a crowded scene (60 targets)', () => {
    const { metrics } = runFor(new Engine({ seed: 7, vessels: 40, aircraft: 20 }), 60000);
    // Before retuning this scenario averaged ~13 false tracks (coasting duplicates of manoeuvring targets).
    expect(metrics.falseTracks).toBeLessThanOrEqual(4);
    expect(metrics.matched).toBeGreaterThanOrEqual(55);
  });

  it('is deterministic for a seed', () => {
    expect(runFor(new Engine({ seed: 9 }), 20000)).toEqual(runFor(new Engine({ seed: 9 }), 20000));
  });

  it('degrades gracefully when a sensor fails and recovers when restored', () => {
    const engine = new Engine({ seed: 42 });
    runFor(engine, 40000);
    for (const id of ['RADAR-W', 'RADAR-E']) engine.apply({ type: 'set_sensor', sensorId: sensorId(id), online: false });
    const degraded = runFor(engine, 40000);
    for (const id of ['RADAR-W', 'RADAR-E']) engine.apply({ type: 'set_sensor', sensorId: sensorId(id), online: true });
    const recovered = runFor(engine, 40000);
    expect(degraded.sensors.filter((s) => !s.online)).toHaveLength(2);
    expect(degraded.metrics.matched).toBeLessThan(recovered.metrics.matched);
    expect(recovered.metrics.matched).toBeGreaterThanOrEqual(10);
  });
});

describe('Engine controls', () => {
  it('pauses and resumes', () => {
    const engine = new Engine({ seed: 1 });
    runFor(engine, 1000);
    engine.apply({ type: 'pause' });
    const a = engine.tick(100);
    const b = engine.tick(100);
    expect(a.paused).toBe(true);
    expect(b.time).toBe(a.time);
    engine.apply({ type: 'resume' });
    expect(engine.tick(100).time).toBeGreaterThan(a.time);
  });

  it('scales simulated time by the playback rate', () => {
    const engine = new Engine({ seed: 1 });
    engine.apply({ type: 'set_rate', rate: 4 });
    expect(engine.tick(100).time).toBe(400);
  });

  it('reports an error for an unknown sensor and resets on request', () => {
    const engine = new Engine({ seed: 1 });
    expect(engine.apply({ type: 'set_sensor', sensorId: sensorId('GHOST'), online: false })).toMatch(/unknown sensor/);
    runFor(engine, 5000);
    engine.apply({ type: 'reset', seed: 3 });
    expect(engine.snapshot().time).toBe(0);
    expect(engine.snapshot().tracks).toHaveLength(0);
  });

  it('announces the protocol and arena on hello', () => {
    expect(new Engine().hello()).toMatchObject({ type: 'hello', protocolVersion: 1, arena: { width: 20000 } });
  });
});
