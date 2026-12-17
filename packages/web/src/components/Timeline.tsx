import type { Snapshot } from '@tfc/shared';
import { formatClock } from '../lib/viewport';

interface Props {
  history: readonly Snapshot[];
  cursor: number | null;
  onScrub(index: number | null): void;
}

export function Timeline({ history, cursor, onScrub }: Props) {
  const max = Math.max(0, history.length - 1);
  const value = cursor ?? max;
  const shown = history[value];
  const live = cursor === null;
  return (
    <div className="timeline">
      <input
        type="range"
        min={0}
        max={max}
        value={value}
        disabled={history.length < 2}
        aria-label="Replay position"
        onChange={(e) => onScrub(Number(e.target.value))}
      />
      <span className="clock">{shown ? formatClock(shown.time) : '--:--'}</span>
      <button type="button" className={live ? 'live active' : 'live'} onClick={() => onScrub(null)} disabled={live}>
        {live ? '● LIVE' : 'Go live'}
      </button>
    </div>
  );
}
