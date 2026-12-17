# Track Fusion Console

A live multi-sensor track fusion system, written end to end in TypeScript: a simulated sensor network (radar, AIS, optical) streams noisy, lossy, **late and out-of-order** reports to a Kalman-filter fusion server, which pushes a single fused picture over WebSockets to a React operator map with replay.

## Why TypeScript

One schema package, `@tfc/shared`, defines the wire protocol once as [Zod](https://zod.dev) schemas, and the types are inferred from them. The simulator, fusion server and browser UI all import the same definitions:

- **Discriminated unions + exhaustive `switch`**: `toMeasurement` handles every sensor kind via `assertNever`. Add a sensor to the protocol and the build fails until fusion handles it.
- **Runtime validation at every boundary**: the server validates operator commands, the browser validates every server frame. Malformed input gets a readable error, not a crash.
- **Branded types** (`TrackId`, `SensorId`, `Millis`) so identities and time units can't be swapped by accident.

## Architecture

```
packages/
  shared/   protocol schemas, branded ids, parse helpers
  server/   simulator -> tracker (Kalman fusion) -> engine -> ws server
  web/      React + canvas map, track table, sensor fault injection, replay timeline
```

**Fusion** (`packages/server/src/fusion`)

| Piece | What it does |
| --- | --- |
| `kalman.ts` | Constant-velocity Kalman filter; Joseph-form update keeps covariance symmetric positive-definite |
| `measurement.ts` | Radar polar -> Cartesian with first-order covariance propagation (anisotropic error ellipses) |
| `tracker.ts` | Mahalanobis-gated nearest-neighbour association, hard identity match for AIS, tentative -> confirmed -> coasting -> dropped lifecycle, stale-report rejection |
| `metrics.ts` | RMSE / false tracks / missed targets against simulator ground truth |

**Simulator** (`packages/server/src/sim`): deterministic per seed (mulberry32). Sensors have range limits, detection probability, Gaussian noise, radar clutter (Poisson false alarms) and per-sensor latency, so reports genuinely arrive out of order.

**Console**: tracks coloured by class, 2σ uncertainty ellipses from the filter covariance, velocity vectors, sensor coverage rings, a 90 s client-side replay buffer you can scrub, playback rate control, and a **Fail / Restore** button per sensor to watch fusion degrade and recover.

## Run it

```bash
npm install
npm run dev        # server on :8787, web on :5173
```

Env: `PORT`, `SEED` (server), `VITE_WS_URL` (web).

## Quality gates

```bash
npm run verify     # lint + typecheck + tests with coverage thresholds + production build
```

- **Unit / property tests** (Vitest + fast-check): matrix inverse, Kalman covariance invariants, viewport round-trips, ellipse geometry.
- **Behavioural tests**: lifecycle, multi-sensor fusion, identity separation of vessels 40 m apart, arrival-order insensitivity, stale rejection.
- **End-to-end quality test**: with the default scenario the engine must match >= 10 of 12 targets at < 60 m RMSE, degrade when both radars fail, and recover when they return.
- **Integration test**: a real WebSocket server and client exchange schema-validated frames, operator commands and malformed input.
- **CI** (`.github/workflows/ci.yml`): lint + typecheck, tests on Node 22 and 24 with coverage thresholds enforced per package, production build, and `npm audit`. Dependabot is configured.

## Known simplifications

- Association is greedy nearest-neighbour per measurement, not global (Hungarian / JPDA). Dense crossings can swap tracks.
- A late report older than the filter time is folded in at the current filter time (bounded by `staleMs`), not re-run through history.
- Geometry is a local flat plane in meters; no geodesy.
- No browser-level (Playwright) tests yet; the UI is covered by component and reducer tests.
