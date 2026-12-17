import { fireEvent, render, screen, within } from '@testing-library/react';
import { sensorId } from '@tfc/shared';
import { describe, expect, it, vi } from 'vitest';
import { MetricsBar } from '../src/components/MetricsBar';
import { SensorPanel } from '../src/components/SensorPanel';
import { Timeline } from '../src/components/Timeline';
import { TrackTable } from '../src/components/TrackTable';
import { snapshot, track } from './fixtures';

describe('TrackTable', () => {
  it('lists live tracks first, tentative last, with speed and sensors', () => {
    render(
      <TrackTable
        tracks={[track(3, { status: 'tentative' }), track(2, { identity: 'MMSI-7', sensors: ['ais', 'radar'] }), track(1, { status: 'coasting' })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual(['T2', 'T1', 'T3']);
    expect(screen.getByText('vessel · MMSI-7')).toBeInTheDocument();
    expect(screen.getAllByText('5 m/s').length).toBe(3);
    expect(screen.getByText('ais, radar')).toBeInTheDocument();
    expect(screen.getByText('Tracks (2 live)')).toBeInTheDocument();
  });

  it('selects on click and deselects on a second click', () => {
    const onSelect = vi.fn();
    const { rerender } = render(<TrackTable tracks={[track(1)]} selectedId={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('T1'));
    expect(onSelect).toHaveBeenLastCalledWith(1);
    rerender(<TrackTable tracks={[track(1)]} selectedId={1} onSelect={onSelect} />);
    expect(screen.getByRole('row', { selected: true })).toBeInTheDocument();
    fireEvent.click(screen.getByText('T1'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('shows an empty state', () => {
    render(<TrackTable tracks={[]} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText('No tracks yet')).toBeInTheDocument();
  });
});

describe('SensorPanel', () => {
  const sensors = [
    { id: sensorId('A'), kind: 'radar' as const, position: { x: 0, y: 0 }, range: 1, online: true },
    { id: sensorId('B'), kind: 'ais' as const, position: { x: 0, y: 0 }, range: 1, online: false },
  ];

  it('offers Fail for online sensors and Restore for offline ones', () => {
    const onToggle = vi.fn();
    render(<SensorPanel sensors={sensors} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fail A' }));
    expect(onToggle).toHaveBeenCalledWith(sensors[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Restore B' }));
    expect(onToggle).toHaveBeenLastCalledWith(sensors[1]);
  });
});

describe('Timeline', () => {
  const history = [snapshot(1000), snapshot(2000), snapshot(63_000)];

  it('shows LIVE at the newest frame and disables the live button', () => {
    render(<Timeline history={history} cursor={null} onScrub={() => {}} />);
    expect(screen.getByText('01:03')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /LIVE/ })).toBeDisabled();
  });

  it('scrubs and returns to live', () => {
    const onScrub = vi.fn();
    render(<Timeline history={history} cursor={0} onScrub={onScrub} />);
    expect(screen.getByText('00:01')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Replay position'), { target: { value: '1' } });
    expect(onScrub).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(onScrub).toHaveBeenLastCalledWith(null);
  });

  it('disables the slider until there is something to scrub', () => {
    render(<Timeline history={[]} cursor={null} onScrub={() => {}} />);
    expect(screen.getByLabelText('Replay position')).toBeDisabled();
    expect(screen.getByText('--:--')).toBeInTheDocument();
  });
});

describe('MetricsBar', () => {
  it('formats the quality metrics', () => {
    render(<MetricsBar metrics={{ matched: 11, rmse: 23.456, falseTracks: 1, missedTargets: 1 }} />);
    expect(screen.getByText('23.5 m')).toBeInTheDocument();
    expect(screen.getByText('Matched').nextSibling?.textContent).toBe('11');
  });
});
