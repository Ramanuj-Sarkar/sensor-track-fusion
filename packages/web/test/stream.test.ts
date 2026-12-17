import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, initialStreamState, pushBounded, streamReducer, viewedSnapshot, type StreamState } from '../src/lib/stream';
import { snapshot } from './fixtures';

const feed = (state: StreamState, times: number[]) =>
  times.reduce((s, t) => streamReducer(s, { type: 'message', message: snapshot(t) }), state);

describe('pushBounded', () => {
  it('never exceeds the limit and keeps the newest items', () => {
    expect(pushBounded([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
    expect(pushBounded([1], 2, 3)).toEqual([1, 2]);
  });
});

describe('streamReducer', () => {
  it('opens on hello, recording the arena and clearing history', () => {
    const s = streamReducer(feed(initialStreamState, [100]), {
      type: 'message',
      message: { type: 'hello', protocolVersion: 1, arena: { width: 10, height: 20 } },
    });
    expect(s).toMatchObject({ connection: 'open', arena: { width: 10, height: 20 }, history: [] });
  });

  it('tracks connection state and server errors', () => {
    expect(streamReducer(initialStreamState, { type: 'closed' }).connection).toBe('closed');
    expect(streamReducer(initialStreamState, { type: 'connecting' }).connection).toBe('connecting');
    const s = streamReducer(initialStreamState, { type: 'message', message: { type: 'error', message: 'boom' } });
    expect(s.lastError).toBe('boom');
  });

  it('appends snapshots and follows the live edge by default', () => {
    const s = feed(initialStreamState, [100, 200, 300]);
    expect(s.history).toHaveLength(3);
    expect(viewedSnapshot(s)?.time).toBe(300);
  });

  it('replaces the last frame when the sim time does not advance (paused)', () => {
    const s = streamReducer(feed(initialStreamState, [100, 200]), { type: 'message', message: snapshot(200, { paused: true }) });
    expect(s.history).toHaveLength(2);
    expect(s.history[1]?.paused).toBe(true);
  });

  it('starts a fresh timeline when time goes backwards (server reset)', () => {
    const s = feed(feed(initialStreamState, [100, 200, 300]), [50]);
    expect(s.history.map((h) => h.time)).toEqual([50]);
    expect(s.cursor).toBeNull();
  });

  it('bounds history to HISTORY_LIMIT', () => {
    const s = feed(initialStreamState, Array.from({ length: HISTORY_LIMIT + 25 }, (_, i) => (i + 1) * 100));
    expect(s.history).toHaveLength(HISTORY_LIMIT);
    expect(s.history[0]?.time).toBe(2600);
  });

  describe('scrubbing', () => {
    const base = feed(initialStreamState, [100, 200, 300, 400]);

    it('pins the view to a past frame while live data keeps arriving', () => {
      const s = feed(streamReducer(base, { type: 'scrub', index: 1 }), [500]);
      expect(s.cursor).toBe(1);
      expect(viewedSnapshot(s)?.time).toBe(200);
      expect(s.history).toHaveLength(5);
    });

    it('scrubbing to the newest frame, or null, goes live', () => {
      expect(streamReducer(base, { type: 'scrub', index: 3 }).cursor).toBeNull();
      expect(streamReducer(streamReducer(base, { type: 'scrub', index: 0 }), { type: 'scrub', index: null }).cursor).toBeNull();
    });

    it('clamps out-of-range indices and ignores scrubs with no history', () => {
      expect(streamReducer(base, { type: 'scrub', index: -9 }).cursor).toBe(0);
      expect(streamReducer(base, { type: 'scrub', index: 99 }).cursor).toBeNull();
      expect(streamReducer(initialStreamState, { type: 'scrub', index: 2 }).cursor).toBeNull();
    });

    it('keeps the same frame in view as old frames fall off a full buffer', () => {
      let s = feed(initialStreamState, Array.from({ length: HISTORY_LIMIT }, (_, i) => (i + 1) * 100));
      s = streamReducer(s, { type: 'scrub', index: 10 });
      const viewed = viewedSnapshot(s)?.time;
      s = feed(s, [(HISTORY_LIMIT + 1) * 100]);
      expect(viewedSnapshot(s)?.time).toBe(viewed);
      // Eventually the pinned frame scrolls out; the cursor stays at the oldest frame.
      s = feed(s, Array.from({ length: 20 }, (_, i) => (HISTORY_LIMIT + 2 + i) * 100));
      expect(s.cursor).toBe(0);
    });
  });
});
