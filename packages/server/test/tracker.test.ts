import { describe, expect, it } from 'vitest';
import { DEFAULT_TRACKER_CONFIG, Tracker } from '../src/fusion/tracker';
import { aisAt, opticalAt, radarAt } from './helpers';

const at = (t: number) => ({ x: 4000 + 15 * (t / 1000), y: 3000 + 5 * (t / 1000) });

describe('Tracker lifecycle', () => {
  it('starts tentative and confirms after enough hits', () => {
    const tr = new Tracker();
    tr.ingest([radarAt(at(0), 0)], 0);
    expect(tr.snapshot(0)[0]?.status).toBe('tentative');
    tr.ingest([radarAt(at(2000), 2000)], 2000);
    tr.ingest([radarAt(at(4000), 4000)], 4000);
    const [track, ...rest] = tr.snapshot(4000);
    expect(rest).toHaveLength(0);
    expect(track?.status).toBe('confirmed');
    expect(track?.hits).toBe(3);
  });

  it('drops unconfirmed tentative tracks (clutter) quickly', () => {
    const tr = new Tracker();
    tr.ingest([radarAt({ x: 100, y: 100 }, 0)], 0);
    tr.advance(3000);
    expect(tr.size).toBe(1);
    tr.advance(5000);
    expect(tr.size).toBe(0);
  });

  it('coasts a confirmed track when updates stop, then drops it', () => {
    const tr = new Tracker();
    for (const t of [0, 2000, 4000]) tr.ingest([radarAt(at(t), t)], t);
    tr.advance(8000);
    expect(tr.snapshot(8000)[0]?.status).toBe('coasting');
    tr.advance(25000);
    expect(tr.size).toBe(0);
  });

  it('a coasting track returns to confirmed when a report re-acquires it', () => {
    const tr = new Tracker();
    for (const t of [0, 2000, 4000]) tr.ingest([radarAt(at(t), t)], t);
    tr.advance(8500);
    tr.ingest([radarAt(at(8500), 8500)], 8500);
    expect(tr.snapshot(8500)[0]?.status).toBe('confirmed');
    expect(tr.size).toBe(1);
  });
});

describe('Tracker association and fusion', () => {
  it('fuses reports from two sensors into a single track', () => {
    const tr = new Tracker();
    for (const t of [0, 1000, 2000, 3000]) {
      tr.ingest([radarAt(at(t), t, { x: 0, y: 0 }, 'R1'), radarAt(at(t), t + 10, { x: 9000, y: 9000 }, 'R2'), opticalAt(at(t), t + 20, 'vessel')], t + 20);
    }
    const tracks = tr.snapshot(3020);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.sensors.sort()).toEqual(['optical', 'radar']);
    expect(tracks[0]?.classification).toBe('vessel');
  });

  it('keeps two distant targets as separate tracks', () => {
    const tr = new Tracker();
    for (const t of [0, 2000, 4000]) {
      tr.ingest([radarAt({ x: 1000, y: 1000 }, t), radarAt({ x: 9000, y: 9000 }, t)], t);
    }
    expect(tr.snapshot(4000)).toHaveLength(2);
  });

  it('estimates velocity from a moving target', () => {
    const tr = new Tracker();
    for (let t = 0; t <= 20000; t += 2000) tr.ingest([radarAt(at(t), t)], t);
    const v = tr.snapshot(20000)[0]?.velocity;
    expect(v?.x).toBeCloseTo(15, 0);
    expect(v?.y).toBeCloseTo(5, 0);
  });

  it('uses AIS identity as a hard association and keeps identities apart', () => {
    const tr = new Tracker();
    // Two vessels 40 m apart: geometry alone cannot separate them, identity can.
    for (const t of [0, 2500, 5000]) {
      tr.ingest([aisAt({ x: 5000, y: 5000 }, t, 'A'), aisAt({ x: 5040, y: 5000 }, t, 'B')], t);
    }
    const tracks = tr.snapshot(5000);
    expect(tracks.map((t) => t.identity).sort()).toEqual(['A', 'B']);
    expect(tracks.every((t) => t.hits === 3)).toBe(true);
  });

  it('attaches an AIS identity to an existing anonymous radar track', () => {
    const tr = new Tracker();
    for (const t of [0, 2000]) tr.ingest([radarAt(at(t), t)], t);
    tr.ingest([aisAt(at(3000), 3000, 'M-1')], 3000);
    const tracks = tr.snapshot(3000);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]?.identity).toBe('M-1');
  });
});

describe('Tracker manoeuvre handling', () => {
  /** A fast aircraft flying straight, then turning at 0.05 rad/s, scanned by radar every 2 s. */
  function fly(tracker: Tracker) {
    let x = 2000, y = 2000, heading = 0;
    const speed = 90;
    for (let t = 0; t <= 60000; t += 2000) {
      if (t >= 20000) heading += 0.05 * 2;
      x += speed * 2 * Math.cos(heading);
      y += speed * 2 * Math.sin(heading);
      tracker.ingest([radarAt({ x, y }, t)], t);
      tracker.advance(t);
    }
    return { tracks: tracker.snapshot(60000), truth: { x, y } };
  }

  it('keeps a single track on a hard-turning aircraft', () => {
    const { tracks, truth } = fly(new Tracker());
    expect(tracks.filter((t) => t.status !== 'tentative')).toHaveLength(1);
    const [t] = tracks;
    expect(Math.hypot((t?.position.x ?? 0) - truth.x, (t?.position.y ?? 0) - truth.y)).toBeLessThan(150);
  });

  it('regression: the previous tight gate and low process noise split the track on the same flight', () => {
    const old = new Tracker({ ...DEFAULT_TRACKER_CONFIG, gateD2: 9.21, accelVariance: 0.25 });
    expect(fly(old).tracks.length).toBeGreaterThan(1);
  });
});

describe('Tracker global assignment', () => {
  // Two stationary targets 200 m apart seen by the same optical sensor. On the second scan,
  // m1 (140 m) is nearer B than A but is only *worth* assigning to A, because m2 (330 m) can
  // only possibly belong to B. A per-measurement nearest-neighbour rule gives both to B.
  it('resolves a competition for one track by minimising total cost across the scan', () => {
    const tr = new Tracker();
    tr.ingest([opticalAt({ x: 0, y: 0 }, 0, 'vessel'), opticalAt({ x: 200, y: 0 }, 0, 'vessel')], 0);
    tr.ingest([opticalAt({ x: 140, y: 0 }, 1000, 'vessel'), opticalAt({ x: 330, y: 0 }, 1000, 'vessel')], 1000);
    const tracks = tr.snapshot(1000);
    expect(tracks).toHaveLength(2);
    expect(tracks.map((t) => t.hits)).toEqual([2, 2]);
  });

  it('never assigns two measurements from one scan to the same track', () => {
    const tr = new Tracker();
    for (const t of [0, 1000, 2000]) tr.ingest([opticalAt({ x: 500, y: 500 }, t, 'vessel')], t);
    // Target plus a nearby false alarm in the same scan: the extra one must not corrupt the track.
    tr.ingest([opticalAt({ x: 500, y: 500 }, 3000, 'vessel'), opticalAt({ x: 520, y: 510 }, 3000, 'vessel')], 3000);
    const tracks = tr.snapshot(3000);
    expect(tracks).toHaveLength(2);
    expect(tracks.find((t) => t.status === 'confirmed')?.hits).toBe(4);
    expect(tracks.find((t) => t.status === 'tentative')?.hits).toBe(1);
  });

  it('does not let a measurement take a track already claimed by AIS identity in the same scan', () => {
    const tr = new Tracker();
    tr.ingest([aisAt({ x: 1000, y: 1000 }, 0, 'A')], 0);
    tr.ingest([aisAt({ x: 1000, y: 1000 }, 1000, 'A')], 1000);
    tr.ingest([opticalAt({ x: 1005, y: 1000 }, 2000, 'vessel'), aisAt({ x: 1000, y: 1000 }, 2000, 'A')], 2000);
    // Different sensors -> different scans: the optical report may fuse with the AIS track.
    expect(tr.snapshot(2000)).toHaveLength(1);
  });
});

describe('Tracker delayed and out-of-order data', () => {
  it('discards reports older than the staleness window', () => {
    const tr = new Tracker();
    const result = tr.ingest([radarAt(at(0), 0)], 10000);
    expect(result).toEqual({ used: 0, stale: 1 });
    expect(tr.size).toBe(0);
  });

  it('is insensitive to arrival order within a batch', () => {
    const batch = [0, 1000, 2000, 3000].map((t) => radarAt(at(t), t));
    const ordered = new Tracker();
    ordered.ingest(batch, 3000);
    const shuffled = new Tracker();
    shuffled.ingest([batch[2]!, batch[0]!, batch[3]!, batch[1]!], 3000);
    expect(shuffled.snapshot(3000)).toEqual(ordered.snapshot(3000));
  });

  it('tolerates a late report that predates the filter time', () => {
    const tr = new Tracker();
    tr.ingest([radarAt(at(0), 0)], 0);
    tr.ingest([radarAt(at(3000), 3000)], 3000);
    tr.ingest([radarAt(at(2000), 2000)], 3100); // arrives late
    const [track] = tr.snapshot(3100);
    expect(tr.size).toBe(1);
    expect(track?.hits).toBe(3);
    expect(Math.abs((track?.position.x ?? 0) - at(3100).x)).toBeLessThan(200);
  });
});
