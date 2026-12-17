import { describe, expect, it } from 'vitest';
import { createRng } from '../src/sim/rng';
import { ARENA, Simulator } from '../src/sim/simulator';

const run = (seed: number, ms = 20000) => {
  const sim = new Simulator({ seed, vessels: 5, aircraft: 3 });
  const reports = [];
  for (let t = 0; t < ms; t += 100) {
    sim.step(100);
    reports.push(...sim.drain());
  }
  return { sim, reports };
};

describe('rng', () => {
  it('is deterministic per seed and uniform in [0,1)', () => {
    const a = createRng(7);
    const b = createRng(7);
    const xs = Array.from({ length: 100 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b.next()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it('gaussian samples have roughly zero mean and unit variance', () => {
    const r = createRng(1);
    const xs = Array.from({ length: 20000 }, () => r.gauss());
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
    expect(Math.abs(mean)).toBeLessThan(0.05);
    expect(variance).toBeGreaterThan(0.9);
    expect(variance).toBeLessThan(1.1);
  });

  it('poisson mean matches lambda', () => {
    const r = createRng(2);
    const xs = Array.from({ length: 20000 }, () => r.poisson(0.6));
    expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeGreaterThan(0.55);
    expect(xs.reduce((s, x) => s + x, 0) / xs.length).toBeLessThan(0.65);
  });
});

describe('Simulator', () => {
  it('is reproducible for a given seed and differs across seeds', () => {
    expect(run(5).reports).toEqual(run(5).reports);
    expect(run(5).sim.truth()).not.toEqual(run(6).sim.truth());
  });

  it('keeps targets inside the arena', () => {
    const { sim } = run(3, 120000);
    for (const t of sim.truth()) {
      expect(t.position.x).toBeGreaterThanOrEqual(0);
      expect(t.position.x).toBeLessThanOrEqual(ARENA.width);
      expect(t.position.y).toBeGreaterThanOrEqual(0);
      expect(t.position.y).toBeLessThanOrEqual(ARENA.height);
    }
  });

  it('produces all three sensor kinds', () => {
    const kinds = new Set(run(1).reports.map((r) => r.sensor));
    expect([...kinds].sort()).toEqual(['ais', 'optical', 'radar']);
  });

  it('delivers reports late and out of measurement order', () => {
    const { reports } = run(1, 30000);
    expect(reports.some((r, i) => i > 0 && r.time < reports[i - 1]!.time)).toBe(true);
  });

  it('only reports AIS for vessels', () => {
    const ais = run(1).reports.filter((r) => r.sensor === 'ais');
    expect(ais.length).toBeGreaterThan(0);
    // 5 vessels have ids 1..5 -> MMSI-200000001..5; aircraft ids 6..8 must never appear.
    expect(ais.every((r) => r.sensor === 'ais' && Number(r.mmsi.slice(5)) - 200000000 <= 5)).toBe(true);
  });

  it('silences a sensor when it is taken offline', () => {
    const sim = new Simulator({ seed: 1, vessels: 5, aircraft: 3 });
    for (const s of sim.sensorStatus()) if (s.kind === 'radar') sim.setSensorOnline(s.id, false);
    const kinds = new Set<string>();
    for (let t = 0; t < 20000; t += 100) {
      sim.step(100);
      sim.drain().forEach((r) => kinds.add(r.sensor));
    }
    expect(kinds.has('radar')).toBe(false);
    expect(kinds.has('optical')).toBe(true);
    expect(sim.setSensorOnline('nope', true)).toBe(false);
  });
});
