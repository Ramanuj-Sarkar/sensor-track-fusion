import type { Track } from '@tfc/shared';
import { speedOf } from '../lib/viewport';

interface Props {
  tracks: readonly Track[];
  selectedId: number | null;
  onSelect(id: number | null): void;
}

const STATUS_ORDER = { confirmed: 0, coasting: 1, tentative: 2 } as const;

export function TrackTable({ tracks, selectedId, onSelect }: Props) {
  const rows = [...tracks].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.id - b.id);
  return (
    <table className="tracks">
      <caption>Tracks ({tracks.filter((t) => t.status !== 'tentative').length} live)</caption>
      <thead>
        <tr>
          <th>ID</th>
          <th>Class</th>
          <th>Status</th>
          <th>Speed</th>
          <th>Sensors</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={5} className="empty">
              No tracks yet
            </td>
          </tr>
        )}
        {rows.map((t) => (
          <tr
            key={t.id}
            className={`${t.status} ${t.id === selectedId ? 'selected' : ''}`}
            aria-selected={t.id === selectedId}
            onClick={() => onSelect(t.id === selectedId ? null : t.id)}
          >
            <td>T{t.id}</td>
            <td>{t.identity ? `${t.classification} · ${t.identity}` : t.classification}</td>
            <td>{t.status}</td>
            <td>{speedOf(t.velocity).toFixed(0)} m/s</td>
            <td>{t.sensors.join(', ') || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
