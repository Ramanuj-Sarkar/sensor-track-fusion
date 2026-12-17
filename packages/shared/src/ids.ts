import { z } from 'zod';

/**
 * Branded primitives. A `TrackId` can't be passed where a `SensorId` is expected,
 * and a raw `number` can't be passed where `Millis` is expected, so unit and
 * identity mix-ups fail at compile time instead of in the field.
 */
export const SensorIdSchema = z.string().min(1).max(64).brand<'SensorId'>();
export type SensorId = z.infer<typeof SensorIdSchema>;

export const TrackIdSchema = z.number().int().nonnegative().brand<'TrackId'>();
export type TrackId = z.infer<typeof TrackIdSchema>;

/** Simulation / measurement time in milliseconds. */
export const MillisSchema = z.number().finite().brand<'Millis'>();
export type Millis = z.infer<typeof MillisSchema>;

export const sensorId = (value: string): SensorId => SensorIdSchema.parse(value);
export const trackId = (value: number): TrackId => TrackIdSchema.parse(value);
export const millis = (value: number): Millis => MillisSchema.parse(value);
