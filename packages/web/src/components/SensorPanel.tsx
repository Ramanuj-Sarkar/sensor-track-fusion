import type { SensorStatus } from '@tfc/shared';

interface Props {
  sensors: readonly SensorStatus[];
  onToggle(sensor: SensorStatus): void;
}

export function SensorPanel({ sensors, onToggle }: Props) {
  return (
    <section aria-label="Sensors" className="panel">
      <h2>Sensors</h2>
      <ul className="sensors">
        {sensors.map((s) => (
          <li key={s.id} className={s.online ? 'online' : 'offline'}>
            <span className="dot" aria-hidden />
            <span className="name">{s.id}</span>
            <span className="kind">{s.kind}</span>
            <button type="button" onClick={() => onToggle(s)} aria-label={`${s.online ? 'Fail' : 'Restore'} ${s.id}`}>
              {s.online ? 'Fail' : 'Restore'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
