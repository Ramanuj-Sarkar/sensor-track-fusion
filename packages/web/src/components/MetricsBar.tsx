import type { Metrics } from '@tfc/shared';

export function MetricsBar({ metrics }: { metrics: Metrics }) {
  const items: [string, string][] = [
    ['Matched', String(metrics.matched)],
    ['RMSE', `${metrics.rmse.toFixed(1)} m`],
    ['False tracks', String(metrics.falseTracks)],
    ['Missed', String(metrics.missedTargets)],
  ];
  return (
    <dl className="metrics" aria-label="Fusion quality vs ground truth">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
