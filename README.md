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
| `hungarian.ts` | Minimum-cost assignment (shortest-augmenting-path Hungarian), rectangular and gated variants; verified against a brute-force oracle |
| `tracker.ts` | Per-scan global assignment on gated Mahalanobis cost, hard identity match for AIS, tentative -> confirmed -> coasting -> dropped lifecycle, stale-report rejection |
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
- **Behavioural tests**: lifecycle, multi-sensor fusion, identity separation of vessels 40 m apart, a case where greedy association fails and global assignment succeeds, arrival-order insensitivity, stale rejection.
- **End-to-end quality test**: with the default scenario the engine must match all 12 targets at < 45 m RMSE with at most 1 false track, hold quality across several seeds and in a 60-target scene, degrade when both radars fail, and recover when they return.
- **Integration test**: a real WebSocket server and client exchange schema-validated frames, operator commands and malformed input.
- **CI** (`.github/workflows/ci.yml`): lint + typecheck, tests on Node 22 and 24 with coverage thresholds enforced per package, production build, and `npm audit`. Dependabot is configured.

## Tuning notes

False tracks were traced to manoeuvring targets (mostly aircraft) escaping an over-tight gate, not to radar clutter: the old track coasted for up to 15 s next to a new track on the same target. Raising process noise (`accelVariance` 0.25 -> 4) and the gate (`gateD2` 9.21 -> 16) cut average false tracks in a 60-target scene from 13.2 to 1.1 and RMSE from 58.8 m to 42.1 m. `Tracker manoeuvre handling` tests pin this, including a case showing the old settings split the track.

## Known simplifications

- Association is globally optimal *within one sensor scan* (Hungarian), but hard-decision: no JPDA/MHT, and no assignment across scans or sensors jointly. In the default scenario targets are far apart, so benchmarked accuracy matches the old greedy rule; the difference shows up in close-spaced and crossing cases (see `Tracker global assignment` tests).
- A late report older than the filter time is folded in at the current filter time (bounded by `staleMs`), not re-run through history.
- Geometry is a local flat plane in meters; no geodesy.
- No browser-level (Playwright) tests yet; the UI is covered by component and reducer tests.
