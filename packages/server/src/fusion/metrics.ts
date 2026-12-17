import type { Metrics, Track, TruthPoint } from '@tfc/shared';

/**
 * Score the fused picture against ground truth. Tentative tracks are ignored
 * (they are not shown as real targets). Matching is greedy nearest-pair within
 * `matchRadius`, with each track and each truth point used at most once.
 */
export function computeMetrics(tracks: readonly Track[], truth: readonly TruthPoint[], matchRadius = 500): Metrics {
  const live = tracks.filter((t) => t.status !== 'tentative');
  const pairs: { ti: number; ui: number; d: number }[] = [];
  live.forEach((t, ti) =>
    truth.forEach((u, ui) => {
      const d = Math.hypot(t.position.x - u.position.x, t.position.y - u.position.y);
      if (d <= matchRadius) pairs.push({ ti, ui, d });
    }),
  );
  pairs.sort((a, b) => a.d - b.d);

  const usedTracks = new Set<number>();
  const usedTruth = new Set<number>();
  let sumSq = 0;
  for (const p of pairs) {
    if (usedTracks.has(p.ti) || usedTruth.has(p.ui)) continue;
    usedTracks.add(p.ti);
    usedTruth.add(p.ui);
    sumSq += p.d * p.d;
  }
  const matched = usedTracks.size;
  return {
    matched,
    rmse: matched === 0 ? 0 : Math.sqrt(sumSq / matched),
    falseTracks: live.length - matched,
    missedTargets: truth.length - matched,
  };
}
