import { z } from 'zod';
import { MillisSchema, SensorIdSchema, TrackIdSchema } from './ids';

export const PROTOCOL_VERSION = 1;

/** Local east/north plane, meters. */
export const Vec2Schema = z.object({ x: z.number(), y: z.number() });
export type Vec2 = z.infer<typeof Vec2Schema>;

export const SensorKindSchema = z.enum(['radar', 'ais', 'optical']);
export type SensorKind = z.infer<typeof SensorKindSchema>;

export const ClassificationSchema = z.enum(['vessel', 'aircraft', 'unknown']);
export type Classification = z.infer<typeof ClassificationSchema>;

// ---------------------------------------------------------------------------
// Sensor reports (simulator -> fusion). Discriminated on `sensor`.
// ---------------------------------------------------------------------------

const reportBase = { sensorId: SensorIdSchema, time: MillisSchema };

/** Polar measurement relative to the radar's own position. */
export const RadarReportSchema = z.object({
  sensor: z.literal('radar'),
  ...reportBase,
  origin: Vec2Schema,
  range: z.number().nonnegative(),
  /** Radians, standard math convention (atan2(dy, dx)). */
  bearing: z.number(),
  sigmaRange: z.number().positive(),
  sigmaBearing: z.number().positive(),
});

/** Cooperative position report carrying a unique vessel identity. */
export const AisReportSchema = z.object({
  sensor: z.literal('ais'),
  ...reportBase,
  mmsi: z.string().min(1),
  position: Vec2Schema,
  sigma: z.number().positive(),
});

/** Cartesian position with a coarse classification. */
export const OpticalReportSchema = z.object({
  sensor: z.literal('optical'),
  ...reportBase,
  position: Vec2Schema,
  sigma: z.number().positive(),
  classification: ClassificationSchema,
});

export const SensorReportSchema = z.discriminatedUnion('sensor', [
  RadarReportSchema,
  AisReportSchema,
  OpticalReportSchema,
]);
export type SensorReport = z.infer<typeof SensorReportSchema>;
export type RadarReport = z.infer<typeof RadarReportSchema>;
export type AisReport = z.infer<typeof AisReportSchema>;
export type OpticalReport = z.infer<typeof OpticalReportSchema>;

// ---------------------------------------------------------------------------
// Fused picture
// ---------------------------------------------------------------------------

export const TrackStatusSchema = z.enum(['tentative', 'confirmed', 'coasting']);
export type TrackStatus = z.infer<typeof TrackStatusSchema>;

export const TrackSchema = z.object({
  id: TrackIdSchema,
  status: TrackStatusSchema,
  position: Vec2Schema,
  velocity: Vec2Schema,
  /** Position covariance (m^2), symmetric 2x2 as {xx, xy, yy}. */
  covariance: z.object({ xx: z.number(), xy: z.number(), yy: z.number() }),
  classification: ClassificationSchema,
  /** Present once a cooperative (AIS) report has been associated. */
  identity: z.string().optional(),
  hits: z.number().int().nonnegative(),
  lastUpdate: MillisSchema,
  /** Sensor kinds that contributed recently. */
  sensors: z.array(SensorKindSchema),
});
export type Track = z.infer<typeof TrackSchema>;

export const TruthPointSchema = z.object({
  id: z.number().int().nonnegative(),
  position: Vec2Schema,
  classification: ClassificationSchema,
});
export type TruthPoint = z.infer<typeof TruthPointSchema>;

export const SensorStatusSchema = z.object({
  id: SensorIdSchema,
  kind: SensorKindSchema,
  position: Vec2Schema,
  range: z.number().positive(),
  online: z.boolean(),
});
export type SensorStatus = z.infer<typeof SensorStatusSchema>;

export const MetricsSchema = z.object({
  /** Truth targets matched to a live (non-tentative) track. */
  matched: z.number().int().nonnegative(),
  /** RMS position error over matched pairs, meters. */
  rmse: z.number().nonnegative(),
  /** Live tracks with no truth target nearby. */
  falseTracks: z.number().int().nonnegative(),
  /** Truth targets with no track. */
  missedTargets: z.number().int().nonnegative(),
});
export type Metrics = z.infer<typeof MetricsSchema>;

// ---------------------------------------------------------------------------
// Wire messages
// ---------------------------------------------------------------------------

export const ArenaSchema = z.object({ width: z.number().positive(), height: z.number().positive() });
export type Arena = z.infer<typeof ArenaSchema>;

export const HelloSchema = z.object({
  type: z.literal('hello'),
  protocolVersion: z.literal(PROTOCOL_VERSION),
  arena: ArenaSchema,
});

export const SnapshotSchema = z.object({
  type: z.literal('snapshot'),
  time: MillisSchema,
  paused: z.boolean(),
  rate: z.number().positive(),
  sensors: z.array(SensorStatusSchema),
  tracks: z.array(TrackSchema),
  truth: z.array(TruthPointSchema),
  metrics: MetricsSchema,
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export const ErrorMessageSchema = z.object({ type: z.literal('error'), message: z.string() });

export const ServerMessageSchema = z.discriminatedUnion('type', [HelloSchema, SnapshotSchema, ErrorMessageSchema]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('set_rate'), rate: z.number().min(0.25).max(8) }),
  z.object({ type: z.literal('set_sensor'), sensorId: SensorIdSchema, online: z.boolean() }),
  z.object({ type: z.literal('reset'), seed: z.number().int().min(0).max(0xffffffff).optional() }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseJson<T>(raw: string, schema: z.ZodType<T>): ParseResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` at ${issue.path.join('.')}` : '';
    return { ok: false, error: `${issue?.message ?? 'invalid message'}${where}` };
  }
  return { ok: true, value: result.data };
}

export const parseClientMessage = (raw: string): ParseResult<ClientMessage> => parseJson(raw, ClientMessageSchema);
export const parseServerMessage = (raw: string): ParseResult<ServerMessage> => parseJson(raw, ServerMessageSchema);
