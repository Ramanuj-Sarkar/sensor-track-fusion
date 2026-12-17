import { describe, expect, it } from 'vitest';
import {
  assertNever,
  millis,
  parseClientMessage,
  parseServerMessage,
  SensorReportSchema,
  sensorId,
  trackId,
} from '../src';

describe('branded ids', () => {
  it('accepts valid values and rejects invalid ones', () => {
    expect(sensorId('R1')).toBe('R1');
    expect(trackId(3)).toBe(3);
    expect(millis(1500)).toBe(1500);
    expect(() => sensorId('')).toThrow();
    expect(() => trackId(-1)).toThrow();
    expect(() => trackId(1.5)).toThrow();
    expect(() => millis(Number.NaN)).toThrow();
  });
});

describe('SensorReportSchema', () => {
  it('discriminates on the sensor field', () => {
    const radar = SensorReportSchema.parse({
      sensor: 'radar',
      sensorId: 'R1',
      time: 1000,
      origin: { x: 0, y: 0 },
      range: 500,
      bearing: 1,
      sigmaRange: 10,
      sigmaBearing: 0.01,
    });
    expect(radar.sensor).toBe('radar');
    const ais = SensorReportSchema.parse({
      sensor: 'ais',
      sensorId: 'A1',
      time: 1000,
      mmsi: 'M1',
      position: { x: 1, y: 2 },
      sigma: 5,
    });
    expect(ais.sensor).toBe('ais');
  });

  it('rejects reports whose fields do not match their sensor kind', () => {
    const bad = SensorReportSchema.safeParse({ sensor: 'ais', sensorId: 'A1', time: 1, range: 5 });
    expect(bad.success).toBe(false);
    expect(SensorReportSchema.safeParse({ sensor: 'lidar' }).success).toBe(false);
  });
});

describe('message parsing', () => {
  it('parses valid client messages', () => {
    expect(parseClientMessage('{"type":"pause"}')).toEqual({ ok: true, value: { type: 'pause' } });
    const rate = parseClientMessage('{"type":"set_rate","rate":2}');
    expect(rate.ok && rate.value.type === 'set_rate' && rate.value.rate).toBe(2);
  });

  it('reports a readable error for malformed input', () => {
    expect(parseClientMessage('nope')).toEqual({ ok: false, error: 'invalid JSON' });
    const bad = parseClientMessage('{"type":"set_rate","rate":100}');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('rate');
    expect(parseClientMessage('{"type":"explode"}').ok).toBe(false);
    expect(parseClientMessage('{"type":"set_sensor","sensorId":"","online":true}').ok).toBe(false);
  });

  it('rejects valid JSON that is not a message object, without a field path', () => {
    const bad = parseClientMessage('5');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).not.toContain(' at ');
  });

  it('parses server error messages and rejects unknown ones', () => {
    expect(parseServerMessage('{"type":"error","message":"x"}').ok).toBe(true);
    expect(parseServerMessage('{"type":"hello","protocolVersion":99,"arena":{"width":1,"height":1}}').ok).toBe(false);
  });
});

describe('assertNever', () => {
  it('throws if reached at runtime', () => {
    expect(() => assertNever('surprise' as never)).toThrow(/Unhandled/);
  });
});
