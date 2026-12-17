import { useState } from 'react';
import { sensorId, type SensorStatus } from '@tfc/shared';
import { MapCanvas } from './components/MapCanvas';
import { MetricsBar } from './components/MetricsBar';
import { SensorPanel } from './components/SensorPanel';
import { Timeline } from './components/Timeline';
import { TrackTable } from './components/TrackTable';
import { useTrackStream } from './lib/useTrackStream';
import { viewedSnapshot } from './lib/stream';

const WS_URL = import.meta.env['VITE_WS_URL'] ?? `ws://${window.location.hostname}:8787`;
const RATES = [0.5, 1, 2, 4] as const;

export function App() {
  const { state, send, scrub } = useTrackStream(WS_URL);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showTruth, setShowTruth] = useState(false);
  const [showUncertainty, setShowUncertainty] = useState(true);

  const snapshot = viewedSnapshot(state);
  const replaying = state.cursor !== null;

  const toggleSensor = (s: SensorStatus) => send({ type: 'set_sensor', sensorId: sensorId(s.id), online: !s.online });

  return (
    <div className="app">
      <header>
        <h1>Track Fusion Console</h1>
        <span className={`conn ${state.connection}`}>{state.connection}</span>
        {state.lastError && <span className="error">{state.lastError}</span>}
        {snapshot && <MetricsBar metrics={snapshot.metrics} />}
      </header>

      <main>
        <div className="map-col">
          {state.arena && snapshot ? (
            <MapCanvas
              arena={state.arena}
              snapshot={snapshot}
              selectedId={selectedId}
              showTruth={showTruth}
              showUncertainty={showUncertainty}
              onSelect={setSelectedId}
            />
          ) : (
            <p className="placeholder">Waiting for the fusion server on {WS_URL}…</p>
          )}
          <Timeline history={state.history} cursor={state.cursor} onScrub={scrub} />
        </div>

        <aside>
          <section className="panel controls" aria-label="Playback">
            <h2>Playback</h2>
            <button type="button" onClick={() => send({ type: snapshot?.paused ? 'resume' : 'pause' })} disabled={replaying}>
              {snapshot?.paused ? 'Resume' : 'Pause'}
            </button>
            <label>
              Rate
              <select
                value={snapshot?.rate ?? 1}
                onChange={(e) => send({ type: 'set_rate', rate: Number(e.target.value) })}
                disabled={replaying}
              >
                {RATES.map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => send({ type: 'reset' })}>
              Reset
            </button>
            <label className="check">
              <input type="checkbox" checked={showUncertainty} onChange={(e) => setShowUncertainty(e.target.checked)} />
              2σ uncertainty
            </label>
            <label className="check">
              <input type="checkbox" checked={showTruth} onChange={(e) => setShowTruth(e.target.checked)} />
              Ground truth
            </label>
          </section>

          {snapshot && <SensorPanel sensors={snapshot.sensors} onToggle={toggleSensor} />}
          {snapshot && <TrackTable tracks={snapshot.tracks} selectedId={selectedId} onSelect={setSelectedId} />}
        </aside>
      </main>
    </div>
  );
}
